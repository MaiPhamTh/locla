// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Kismet} from "../../Kismet.sol";
import {MockERC20} from "../mocks/MockERC20.sol";
import {RevertingToken} from "../mocks/RevertingToken.sol";
import {MerkleBuilder} from "../mocks/MerkleBuilder.sol";

/// @notice Drives Kismet with several creators, recipients, tokens (one can blocklist an account),
/// time warps and arbitrary callers. Keeps ghost accounting that the invariant contract checks.
contract KismetHandler is Test {
    struct Meta {
        Kismet.Kind kind;
        uint256 keyIdx;
        bytes32 seed;
        uint8 n;
    }

    uint128 internal constant MIN = 10_000;

    Kismet public kismet;
    RevertingToken public rev;
    address[] public tokenList;
    address[9] public actors; // 3 creators, 5 recipients, 1 outsider
    uint256[4] internal sharedKeys;
    uint256[8] internal codeKeys;
    address[8] internal codeSigners;

    mapping(uint256 => Meta) internal meta;
    mapping(uint256 => bytes32[][]) internal proofsOf;
    mapping(uint256 => uint128[]) internal amountsOf;
    uint256[] public ids;

    mapping(address => uint256) public minted;
    mapping(uint256 => uint256) public paid;
    mapping(uint256 => uint256) public returned;
    mapping(uint256 => mapping(address => uint256)) public claimsOf;
    mapping(uint256 => mapping(address => uint256)) public codeClaims;
    mapping(uint256 => mapping(address => uint256)) public codeRevokes;
    mapping(uint256 => uint8) internal terminal;
    bool public terminalViolated;
    bool public misdirected;
    uint256 public maxClaimsPerPair;

    // success counters (non-vacuity evidence)
    uint256 public nCreate;
    uint256 public nClaim;
    uint256 public nCancel;
    uint256 public nRefund;
    uint256 public nRefundMany;
    uint256 public nTopUp;
    uint256 public nExtend;
    uint256 public nRevoke;

    constructor(Kismet k, address usdc, address eurc, RevertingToken r) {
        kismet = k;
        rev = r;
        tokenList.push(usdc);
        tokenList.push(eurc);
        tokenList.push(address(r));
        actors[0] = makeAddr("h-creator0");
        actors[1] = makeAddr("h-creator1");
        actors[2] = makeAddr("h-creator2");
        for (uint256 i = 0; i < 5; ++i) {
            actors[3 + i] = makeAddr(string.concat("h-recipient", vm.toString(i)));
        }
        actors[8] = makeAddr("h-outsider");
        for (uint256 i = 0; i < 3; ++i) {
            for (uint256 t = 0; t < 3; ++t) {
                vm.prank(actors[i]);
                MockERC20(tokenList[t]).approve(address(k), type(uint256).max);
            }
        }
        for (uint256 i = 0; i < 4; ++i) {
            sharedKeys[i] = 11 + i;
        }
        // 8 code keys sorted by address ascending
        for (uint256 i = 0; i < 8; ++i) {
            uint256 pk = 2001 + i;
            address a = vm.addr(pk);
            uint256 j = i;
            while (j > 0 && codeSigners[j - 1] > a) {
                codeSigners[j] = codeSigners[j - 1];
                codeKeys[j] = codeKeys[j - 1];
                --j;
            }
            codeSigners[j] = a;
            codeKeys[j] = pk;
        }
    }

    // ------------------------------------------------------------------ views for the invariants

    function idCount() external view returns (uint256) {
        return ids.length;
    }

    function metaKind(uint256 id) external view returns (Kismet.Kind) {
        return meta[id].kind;
    }

    function codeCount(uint256 id) external view returns (uint8) {
        return meta[id].n;
    }

    function codeSignerAt(uint256 i) external view returns (address) {
        return codeSigners[i];
    }

    function tokenCount() external view returns (uint256) {
        return tokenList.length;
    }

    // ------------------------------------------------------------------ actions

    function _base(uint256 actorSeed, uint256 tokSeed, uint256 timing)
        internal
        view
        returns (Kismet.CreateParams memory p, address creator)
    {
        creator = actors[actorSeed % 3];
        p.token = tokenList[tokSeed % 3];
        p.expiry = uint64(block.timestamp + bound(timing, 1 hours, 40 days));
        p.blessing = "h";
    }

    function _register(uint256 id, Kismet.Kind kind) internal {
        meta[id].kind = kind;
        ids.push(id);
        nCreate++;
        _track();
    }

    function createShared(uint256 actorSeed, uint256 tokSeed, uint256 total, uint256 slots, bool lucky, uint256 timing)
        external
    {
        (Kismet.CreateParams memory p, address creator) = _base(actorSeed, tokSeed, timing);
        uint256 id = kismet.nextEnvelopeId();
        slots = bound(slots, 1, 12);
        p.kind = Kismet.Kind.Shared;
        p.slots = uint16(slots);
        p.totalAmount = uint128(bound(total, slots * MIN, slots * MIN + 5e7));
        uint256 windowSel = timing >> 128;
        p.window = windowSel % 3 == 0 ? 0 : uint32(bound(windowSel, 60, 86400));
        p.split = lucky ? Kismet.Split.Lucky : Kismet.Split.Equal;
        p.claimSigner = vm.addr(sharedKeys[actorSeed % 4]);
        meta[id].keyIdx = actorSeed % 4;
        if (lucky) {
            meta[id].seed = keccak256(abi.encode("seed", id));
            p.seedHash = keccak256(abi.encodePacked(meta[id].seed));
        }
        if (!_mint(p.token, creator, p.totalAmount)) return;
        vm.prank(creator);
        kismet.createEnvelope(p);
        _register(id, Kismet.Kind.Shared);
    }

    function createLocked(uint256 actorSeed, uint256 tokSeed, uint256 total, uint256 timing) external {
        (Kismet.CreateParams memory p, address creator) = _base(actorSeed, tokSeed, timing);
        uint256 id = kismet.nextEnvelopeId();
        p.kind = Kismet.Kind.Locked;
        p.slots = 1;
        p.totalAmount = uint128(bound(total, MIN, 5e7));
        p.lockedTo = actors[3 + (tokSeed % 5)];
        if (!_mint(p.token, creator, p.totalAmount)) return;
        vm.prank(creator);
        kismet.createEnvelope(p);
        _register(id, Kismet.Kind.Locked);
    }

    function createPerCode(uint256 actorSeed, uint256 tokSeed, uint256 timing) external {
        (Kismet.CreateParams memory p, address creator) = _base(actorSeed, tokSeed, timing);
        uint256 id = kismet.nextEnvelopeId();
        uint256 windowSel = timing >> 128;
        uint32 window = windowSel % 3 == 0 ? 0 : uint32(bound(windowSel, 60, 86400));
        uint8 n = uint8(bound(actorSeed >> 8, 1, 8));
        address[] memory signers = new address[](n);
        uint128[] memory amounts = new uint128[](n);
        uint256 total;
        for (uint256 i = 0; i < n; ++i) {
            signers[i] = codeSigners[i];
            amounts[i] = MIN + uint128(uint256(keccak256(abi.encode(actorSeed, i))) % 40_000);
            total += amounts[i];
        }
        if (!_mint(p.token, creator, total)) return;
        vm.prank(creator);
        kismet.createPerCodeEnvelope(p.token, p.expiry, window, "h", signers, amounts);
        bytes32[][] memory proofs = MerkleBuilder.proofs(MerkleBuilder.leaves(signers, amounts));
        for (uint256 i = 0; i < n; ++i) {
            proofsOf[id].push(proofs[i]);
            amountsOf[id].push(amounts[i]);
        }
        meta[id].n = n;
        _register(id, Kismet.Kind.PerCode);
    }

    function claimShared(uint256 idSeed, uint256 recSeed, uint256 callerSeed) external {
        uint256 id = _pick(idSeed, Kismet.Kind.Shared, true);
        if (id == 0) return;
        address recipient = actors[3 + (recSeed % 5)];
        address token = kismet.getEnvelope(id).token;
        bytes memory sig = _sign(sharedKeys[meta[id].keyIdx], id, recipient);
        uint256[9] memory before = _snap(token);
        bytes32 seed = meta[id].seed;
        vm.prank(actors[callerSeed % 9]);
        try kismet.claim(id, recipient, seed, sig) {
            _afterClaim(id, token, recipient, before, false);
        } catch {}
        _track();
    }

    function claimLocked(uint256 idSeed, uint256 callerSeed) external {
        uint256 id = _pick(idSeed, Kismet.Kind.Locked, true);
        if (id == 0) return;
        Kismet.Envelope memory e = kismet.getEnvelope(id);
        uint256[9] memory before = _snap(e.token);
        vm.prank(actors[callerSeed % 9]);
        try kismet.claimLocked(id) {
            _afterClaim(id, e.token, e.lockedTo, before, false);
        } catch {}
        _track();
    }

    function claimCode(uint256 idSeed, uint256 codeSeed, uint256 recSeed, uint256 callerSeed) external {
        uint256 id = _pick(idSeed, Kismet.Kind.PerCode, true);
        if (id == 0) return;
        uint256 idx = codeSeed % meta[id].n;
        address recipient = actors[3 + (recSeed % 5)];
        address token = kismet.getEnvelope(id).token;
        bytes memory sig = _sign(codeKeys[idx], id, recipient);
        uint256[9] memory before = _snap(token);
        address codeSigner = codeSigners[idx];
        uint128 amount = amountsOf[id][idx];
        bytes32[] memory proof = proofsOf[id][idx];
        vm.prank(actors[callerSeed % 9]);
        try kismet.claimCode(id, recipient, codeSigner, amount, proof, sig) {
            codeClaims[id][codeSigner]++;
            _afterClaim(id, token, recipient, before, true);
        } catch {}
        _track();
    }

    function revokeCode(uint256 idSeed, uint256 codeSeed, uint256 callerSeed) external {
        uint256 id = _pick(idSeed, Kismet.Kind.PerCode, true);
        if (id == 0) return;
        Kismet.Envelope memory e = kismet.getEnvelope(id);
        uint256 idx = codeSeed % meta[id].n;
        address caller = callerSeed % 5 == 0 ? actors[callerSeed % 9] : e.creator;
        uint256[9] memory before = _snap(e.token);
        address codeSigner = codeSigners[idx];
        uint128 amount = amountsOf[id][idx];
        bytes32[] memory proof = proofsOf[id][idx];
        vm.prank(caller);
        try kismet.revokeCode(id, codeSigner, amount, proof) {
            codeRevokes[id][codeSigner]++;
            _onlyChanged(e.token, before, e.creator, id, false);
            nRevoke++;
        } catch {}
        _track();
    }

    function cancel(uint256 idSeed, uint256 callerSeed) external {
        uint256 id = _pick(idSeed, Kismet.Kind.Shared, false);
        if (id == 0) return;
        Kismet.Envelope memory e = kismet.getEnvelope(id);
        address caller = callerSeed % 4 == 0 ? actors[callerSeed % 9] : e.creator;
        uint256[9] memory before = _snap(e.token);
        vm.prank(caller);
        try kismet.cancel(id) {
            _onlyChanged(e.token, before, e.creator, id, false);
            nCancel++;
        } catch {}
        _track();
    }

    function refund(uint256 idSeed, uint256 callerSeed) external {
        uint256 id = _pick(idSeed, Kismet.Kind.Shared, false);
        if (id == 0) return;
        Kismet.Envelope memory e = kismet.getEnvelope(id);
        uint256[9] memory before = _snap(e.token);
        vm.prank(actors[callerSeed % 9]);
        try kismet.refund(id) {
            _onlyChanged(e.token, before, e.creator, id, true);
            nRefund++;
        } catch {}
        _track();
    }

    struct Batch {
        uint256[] list;
        uint256[] rem;
        Kismet.State[] st;
        uint256[9][3] bal;
    }

    function refundMany(uint256 seed, uint256 count) external {
        if (ids.length == 0) return;
        count = bound(count, 1, 8);
        Batch memory b;
        b.list = new uint256[](count);
        b.rem = new uint256[](count);
        b.st = new Kismet.State[](count);
        for (uint256 i = 0; i < count; ++i) {
            b.list[i] = ids[uint256(keccak256(abi.encode(seed, i))) % ids.length];
            Kismet.Envelope memory e = kismet.getEnvelope(b.list[i]);
            b.rem[i] = e.remainingAmount;
            b.st[i] = e.state;
        }
        for (uint256 t = 0; t < 3; ++t) {
            b.bal[t] = _snap(tokenList[t]);
        }
        vm.prank(actors[seed % 9]);
        try kismet.refundMany(b.list) {
            _settle(b);
        } catch {}
        _track();
    }

    function _settle(Batch memory b) internal {
        uint256[3] memory expectedOut;
        for (uint256 i = 0; i < b.list.length; ++i) {
            bool seen;
            for (uint256 j = 0; j < i; ++j) {
                if (b.list[j] == b.list[i]) seen = true;
            }
            Kismet.Envelope memory e = kismet.getEnvelope(b.list[i]);
            if (!seen && b.st[i] == Kismet.State.Active && e.state == Kismet.State.Refunded) {
                returned[b.list[i]] += b.rem[i];
                for (uint256 t = 0; t < 3; ++t) {
                    if (tokenList[t] == e.token) expectedOut[t] += b.rem[i];
                }
                nRefundMany++;
            }
        }
        // the tokens that arrived at creators equal what was refunded; nobody else gained anything
        for (uint256 t = 0; t < 3; ++t) {
            uint256[9] memory afterBal = _snap(tokenList[t]);
            uint256 gained;
            for (uint256 a = 0; a < 9; ++a) {
                if (afterBal[a] < b.bal[t][a]) {
                    misdirected = true;
                } else if (a >= 3) {
                    if (afterBal[a] != b.bal[t][a]) misdirected = true;
                } else {
                    gained += afterBal[a] - b.bal[t][a];
                }
            }
            if (gained != expectedOut[t]) misdirected = true;
        }
    }

    function topUp(uint256 idSeed, uint256 amount, uint256 slots) external {
        uint256 id = _pick(idSeed, Kismet.Kind.Shared, false);
        if (id == 0) return;
        Kismet.Envelope memory e = kismet.getEnvelope(id);
        amount = bound(amount, 0, 3e7);
        slots = bound(slots, 0, 4);
        if (amount != 0 && !_mint(e.token, e.creator, amount)) return;
        vm.prank(e.creator);
        try kismet.topUp(id, uint128(amount), uint16(slots)) {
            nTopUp++;
        } catch {}
        _track();
    }

    function extend(uint256 idSeed, uint256 add) external {
        uint256 id = _pick(idSeed, Kismet.Kind.Shared, false);
        if (id == 0) return;
        Kismet.Envelope memory e = kismet.getEnvelope(id);
        uint256 cap = block.timestamp + 365 days;
        if (uint256(e.expiry) + 1 > cap) return;
        uint64 newExpiry = uint64(bound(add, uint256(e.expiry) + 1, cap));
        vm.prank(e.creator);
        try kismet.extend(id, newExpiry) {
            nExtend++;
        } catch {}
        _track();
    }

    function warp(uint256 dt, uint256 big) external {
        dt = big % 2 == 0 ? bound(dt, 1, 30 days) : bound(dt, 1, 2 hours);
        vm.warp(block.timestamp + dt);
    }

    /// @dev 0 = unblock, 1..3 = block a creator, 4..8 = block a recipient (transfers TO it revert on `rev`)
    function setBlocked(uint256 sel) external {
        sel = sel % 9;
        rev.setBlocked(sel == 0 ? address(0) : actors[sel - 1]);
    }

    // ------------------------------------------------------------------ internals

    function _sign(uint256 pk, uint256 id, address recipient) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, kismet.claimDigest(id, recipient));
        return abi.encodePacked(r, s, v);
    }

    function _mint(address token, address to, uint256 amount) internal returns (bool) {
        if (token == address(rev) && rev.blocked() == to) return false;
        MockERC20(token).mint(to, amount);
        minted[token] += amount;
        return true;
    }

    function _snap(address token) internal view returns (uint256[9] memory out) {
        for (uint256 i = 0; i < 9; ++i) {
            out[i] = MockERC20(token).balanceOf(actors[i]);
        }
    }

    function _afterClaim(uint256 id, address token, address recipient, uint256[9] memory before, bool perCode)
        internal
    {
        uint256[9] memory afterBal = _snap(token);
        for (uint256 i = 0; i < 9; ++i) {
            if (actors[i] == recipient) {
                paid[id] += afterBal[i] - before[i];
            } else if (afterBal[i] != before[i]) {
                misdirected = true;
            }
        }
        if (!perCode) {
            uint256 c = ++claimsOf[id][recipient];
            if (c > maxClaimsPerPair) maxClaimsPerPair = c;
        }
        nClaim++;
    }

    /// @dev Only the envelope creator's balance may change (cancel/refund/revoke); record what it received.
    function _onlyChanged(address token, uint256[9] memory before, address who, uint256 id, bool) internal {
        uint256[9] memory afterBal = _snap(token);
        for (uint256 i = 0; i < 9; ++i) {
            if (actors[i] == who) {
                returned[id] += afterBal[i] - before[i];
            } else if (afterBal[i] != before[i]) {
                misdirected = true;
            }
        }
    }

    /// @dev Pick an envelope of `kind`; `any` ignores the kind restriction when false (cancel/refund/topUp/extend
    /// still target Shared so they are meaningful, but refund also exercises other kinds below).
    function _pick(uint256 seed, Kismet.Kind kind, bool strict) internal view returns (uint256) {
        uint256 len = ids.length;
        if (len == 0) return 0;
        for (uint256 i = 0; i < len; ++i) {
            uint256 id = ids[(seed + i) % len];
            if (strict ? meta[id].kind == kind : (meta[id].kind == kind || (seed % 2 == 0))) return id;
        }
        return 0;
    }

    function _track() internal {
        for (uint256 i = 0; i < ids.length; ++i) {
            uint256 id = ids[i];
            uint8 s = uint8(kismet.getEnvelope(id).state);
            if (terminal[id] != 0 && terminal[id] != s + 1) terminalViolated = true;
            if (s != 0) terminal[id] = s + 1;
        }
    }
}
