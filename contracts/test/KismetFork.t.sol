// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Kismet} from "../Kismet.sol";
import {ArcNativeCoinAuthorityMock, ArcBlocklistMock} from "./mocks/ArcPrecompileMocks.sol";

interface IFiatToken {
    function masterMinter() external view returns (address);
    function blacklister() external view returns (address);
    function isBlacklisted(address account) external view returns (bool);
    function configureMinter(address minter, uint256 allowance) external returns (bool);
    function mint(address to, uint256 amount) external returns (bool);
    function blacklist(address account) external;
}

/// @dev Fork tests against Arc Testnet (chain 5042002) with the real USDC and EURC. Skipped (not failed)
/// when the RPC is unreachable. Set ARC_TESTNET_RPC_URL to override the default endpoint.
contract KismetForkTest is Test {
    address internal constant USDC = 0x3600000000000000000000000000000000000000;
    address internal constant EURC = 0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a;
    address internal constant BLOCKED = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8;
    address internal constant ARC_NATIVE_COIN_AUTHORITY = 0x1800000000000000000000000000000000000000;
    address internal constant ARC_BLOCKLIST = 0x1800000000000000000000000000000000000001;
    uint256 internal constant ARC_TESTNET_CHAIN_ID = 5042002;
    bytes32 internal constant SEED = keccak256("fork-seed");

    Kismet internal kismet;
    address internal creator = makeAddr("fork-creator");
    address internal alice = makeAddr("fork-alice");
    address internal bob = makeAddr("fork-bob");
    address internal stranger = makeAddr("fork-stranger");
    address internal signer;
    uint256 internal signerKey;

    function setUp() public {
        string memory url = vm.envOr("ARC_TESTNET_RPC_URL", string("https://rpc.testnet.arc.io"));
        try vm.createSelectFork(url) returns (uint256) {}
        catch {
            vm.skip(true, "Arc Testnet RPC unreachable");
            return;
        }
        if (block.chainid != ARC_TESTNET_CHAIN_ID) {
            vm.skip(true, "RPC is not Arc Testnet");
            return;
        }
        // Forge's EVM lacks Arc's system contracts (the node exposes placeholder code 0x01 there), but the real
        // USDC implementation calls them. Etch minimal doubles; USDC/EURC proxies, implementations and storage
        // stay real. BLOCKED is blocklisted on the live chain (checked via eth_call), so seed it.
        vm.etch(ARC_NATIVE_COIN_AUTHORITY, type(ArcNativeCoinAuthorityMock).runtimeCode);
        vm.etch(ARC_BLOCKLIST, type(ArcBlocklistMock).runtimeCode);
        vm.allowCheatcodes(ARC_NATIVE_COIN_AUTHORITY); // the double moves balances with vm.deal
        vm.store(ARC_BLOCKLIST, keccak256(abi.encode(BLOCKED, uint256(0))), bytes32(uint256(1)));
        (signer, signerKey) = makeAddrAndKey("fork-claim-signer");
        address[] memory tokens = new address[](2);
        tokens[0] = USDC;
        tokens[1] = EURC;
        kismet = new Kismet(tokens);
    }

    // ------------------------------------------------------------------ helpers

    function tryDeal(address token, address to, uint256 amount) external {
        deal(token, to, amount);
    }

    /// @dev USDC on Arc is also the native token: fund through the native balance (1 USDC = 1e18 wei).
    function _fund(address token, address to, uint256 amount6) internal {
        if (token == USDC) {
            vm.deal(to, IERC20(USDC).balanceOf(to) == 0 ? amount6 * 1e12 : address(to).balance + amount6 * 1e12);
        } else {
            uint256 before = IERC20(token).balanceOf(to);
            try this.tryDeal(token, to, before + amount6) {} catch {}
            if (IERC20(token).balanceOf(to) != before + amount6) {
                // fall back to minting through the issuer's master minter
                address mm = IFiatToken(token).masterMinter();
                vm.prank(mm);
                IFiatToken(token).configureMinter(address(this), type(uint256).max);
                IFiatToken(token).mint(to, amount6);
            }
        }
        // a hard failure here is an environment problem, not a contract result
        if (IERC20(token).balanceOf(to) < amount6) vm.skip(true, "could not fund token on the fork");
    }

    function _approve(address token, address who) internal {
        vm.prank(who);
        IERC20(token).approve(address(kismet), type(uint256).max);
    }

    function _params(address token, uint128 total, uint16 slots) internal view returns (Kismet.CreateParams memory p) {
        p.token = token;
        p.kind = Kismet.Kind.Shared;
        p.split = Kismet.Split.Equal;
        p.totalAmount = total;
        p.slots = slots;
        p.expiry = uint64(block.timestamp + 1 days);
        p.claimSigner = signer;
        p.blessing = "fork";
    }

    function _create(address token, address who, uint128 total, uint16 slots) internal returns (uint256 id) {
        _fund(token, who, total);
        _approve(token, who);
        vm.prank(who);
        id = kismet.createEnvelope(_params(token, total, slots));
    }

    function _sig(uint256 id, address recipient) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerKey, kismet.claimDigest(id, recipient));
        return abi.encodePacked(r, s, v);
    }

    function _claim(uint256 id, address recipient) internal {
        bytes memory sig = _sig(id, recipient);
        vm.prank(stranger);
        kismet.claim(id, recipient, SEED, sig);
    }

    function _bal(address token, address who) internal view returns (uint256) {
        return IERC20(token).balanceOf(who);
    }

    /// @dev Make sure `BLOCKED` is blocklisted on `token` (it already is on USDC; on EURC the issuer's
    /// blacklister is impersonated, which only changes this fork's local state).
    function _ensureBlocked(address token) internal {
        if (!IFiatToken(token).isBlacklisted(BLOCKED)) {
            address bl = IFiatToken(token).blacklister();
            vm.prank(bl);
            IFiatToken(token).blacklist(BLOCKED);
        }
        assertTrue(IFiatToken(token).isBlacklisted(BLOCKED));
    }

    // ------------------------------------------------------------------ environment sanity

    function test_Fork_TokensAreSixDecimalsAndAllowed() public view {
        assertEq(block.chainid, ARC_TESTNET_CHAIN_ID);
        (bool a1, uint8 d1, uint128 m1) = kismet.tokenInfo(USDC);
        (bool a2, uint8 d2, uint128 m2) = kismet.tokenInfo(EURC);
        assertTrue(a1 && a2);
        assertEq(d1, 6);
        assertEq(d2, 6);
        assertEq(m1, 10_000);
        assertEq(m2, 10_000);
    }

    function test_Fork_BlocklistedAddressCannotSendOrReceive() public {
        _ensureBlocked(USDC);
        _fund(USDC, address(this), 10e6);
        vm.expectRevert();
        IERC20(USDC).transfer(BLOCKED, 1e6);
        vm.expectRevert();
        vm.prank(BLOCKED);
        IERC20(USDC).transfer(address(this), 1);
    }

    // ------------------------------------------------------------------ round trips

    function _roundTrip(address token) internal {
        uint256 id = _create(token, creator, 30e6, 3);
        assertEq(_bal(token, address(kismet)), 30e6);
        assertEq(_bal(token, creator), 0);
        _claim(id, alice);
        _claim(id, bob);
        assertEq(_bal(token, alice), 10e6);
        assertEq(_bal(token, bob), 10e6);
        assertEq(_bal(token, stranger), 0);
        vm.warp(block.timestamp + 1 days);
        vm.prank(stranger);
        kismet.refund(id);
        assertEq(_bal(token, creator), 10e6, "unclaimed third goes to the creator");
        assertEq(_bal(token, stranger), 0);
        assertEq(_bal(token, address(kismet)), 0);
        assertEq(uint8(kismet.getEnvelope(id).state), uint8(Kismet.State.Refunded));
    }

    function test_Fork_RoundTrip_USDC() public {
        _roundTrip(USDC);
    }

    function test_Fork_RoundTrip_EURC() public {
        _roundTrip(EURC);
    }

    function _lockedAndPerCode(address token) internal {
        _fund(token, creator, 100e6);
        _approve(token, creator);
        Kismet.CreateParams memory p = _params(token, 5e6, 1);
        p.kind = Kismet.Kind.Locked;
        p.claimSigner = address(0);
        p.lockedTo = alice;
        vm.prank(creator);
        uint256 lockedId = kismet.createEnvelope(p);
        vm.prank(stranger);
        kismet.claimLocked(lockedId);
        assertEq(_bal(token, alice), 5e6);
        _perCode(token);
    }

    function _perCode(address token) internal {
        (address s0, uint256 k0) = makeAddrAndKey("fork-code-0");
        (address s1, uint256 k1) = makeAddrAndKey("fork-code-1");
        address[] memory signers = new address[](2);
        uint128[] memory amounts = new uint128[](2);
        uint256 kLo = s0 < s1 ? k0 : k1;
        signers[0] = s0 < s1 ? s0 : s1;
        signers[1] = s0 < s1 ? s1 : s0;
        amounts[0] = 3e6;
        amounts[1] = 4e6;
        vm.prank(creator);
        uint256 codeId = kismet.createPerCodeEnvelope(token, uint64(block.timestamp + 1 days), 0, "", signers, amounts);
        // proof for a two-leaf tree is the other leaf
        bytes32[] memory proof = new bytes32[](1);
        proof[0] = keccak256(bytes.concat(keccak256(abi.encode(signers[1], amounts[1]))));
        bytes memory sig = _codeSig(kLo, codeId, bob);
        vm.prank(stranger);
        kismet.claimCode(codeId, bob, signers[0], amounts[0], proof, sig);
        assertEq(_bal(token, bob), 3e6);
        // creator revokes the other code and gets it back at once
        uint256 before = _bal(token, creator);
        proof[0] = keccak256(bytes.concat(keccak256(abi.encode(signers[0], amounts[0]))));
        vm.prank(creator);
        kismet.revokeCode(codeId, signers[1], amounts[1], proof);
        assertEq(_bal(token, creator) - before, 4e6);
        assertEq(_bal(token, address(kismet)), 0);
    }

    function _codeSig(uint256 key, uint256 id, address recipient) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, kismet.claimDigest(id, recipient));
        return abi.encodePacked(r, s, v);
    }

    function test_Fork_LockedAndPerCode_USDC() public {
        _lockedAndPerCode(USDC);
    }

    function test_Fork_LockedAndPerCode_EURC() public {
        _lockedAndPerCode(EURC);
    }

    // ------------------------------------------------------------------ blocklist behaviour

    function _blockedRecipient(address token) internal {
        _ensureBlocked(token);
        uint256 id = _create(token, creator, 30e6, 3);
        uint256 kismetBefore = _bal(token, address(kismet));
        bytes memory sig = _sig(id, BLOCKED);
        vm.prank(stranger);
        vm.expectRevert();
        kismet.claim(id, BLOCKED, SEED, sig);
        // the failed claim left everything untouched: the spot is still open
        Kismet.Envelope memory e = kismet.getEnvelope(id);
        assertEq(e.claimedCount, 0);
        assertEq(e.remainingAmount, 30e6);
        assertFalse(kismet.hasClaimed(id, BLOCKED));
        assertEq(_bal(token, address(kismet)), kismetBefore);
        // ... and other recipients are unaffected ("fails alone")
        _claim(id, alice);
        _claim(id, bob);
        assertEq(_bal(token, alice), 10e6);
        assertEq(_bal(token, bob), 10e6);
        assertEq(kismet.getEnvelope(id).claimedCount, 2);

        // a locked envelope for the blocked address cannot be claimed, but the creator still gets a refund
        Kismet.CreateParams memory p = _params(token, 2e6, 1);
        p.kind = Kismet.Kind.Locked;
        p.claimSigner = address(0);
        p.lockedTo = BLOCKED;
        _fund(token, creator, 2e6);
        vm.prank(creator);
        uint256 lockedId = kismet.createEnvelope(p);
        vm.expectRevert();
        kismet.claimLocked(lockedId);
        assertEq(kismet.getEnvelope(lockedId).remainingAmount, 2e6);
        vm.warp(block.timestamp + 1 days);
        uint256 before = _bal(token, creator);
        kismet.refund(lockedId);
        assertEq(_bal(token, creator) - before, 2e6);
    }

    function test_Fork_BlockedRecipientClaimFailsAlone_USDC() public {
        _blockedRecipient(USDC);
    }

    function test_Fork_BlockedRecipientClaimFailsAlone_EURC() public {
        _blockedRecipient(EURC);
    }

    /// @dev Models "creator is blocklisted": the blocked address cannot deposit, so the creator field of a
    /// live envelope is overwritten in storage (envelopes is slot 5, `creator` the low 20 bytes of its first word).
    function _makeCreatorBlocked(uint256 id) internal {
        bytes32 slot = keccak256(abi.encode(id, uint256(5)));
        uint256 word = uint256(vm.load(address(kismet), slot));
        word = (word & ~uint256(type(uint160).max)) | uint256(uint160(BLOCKED));
        vm.store(address(kismet), slot, bytes32(word));
        assertEq(kismet.getEnvelope(id).creator, BLOCKED, "storage hack must take effect");
    }

    function _blockedCreator(address token) internal {
        _ensureBlocked(token);
        uint256 id = _create(token, creator, 6e6, 2);
        _makeCreatorBlocked(id);
        vm.warp(block.timestamp + 1 days);
        vm.prank(stranger);
        vm.expectRevert();
        kismet.refund(id);
        // the creator cannot cancel the money out either, and nothing is half-updated
        vm.prank(BLOCKED);
        vm.expectRevert();
        kismet.cancel(id);
        Kismet.Envelope memory e = kismet.getEnvelope(id);
        assertEq(uint8(e.state), uint8(Kismet.State.Active));
        assertEq(e.remainingAmount, 6e6);
        assertEq(_bal(token, address(kismet)), 6e6);
    }

    function test_Fork_RefundForBlockedCreatorFails_USDC() public {
        _blockedCreator(USDC);
    }

    function test_Fork_RefundForBlockedCreatorFails_EURC() public {
        _blockedCreator(EURC);
    }

    function _refundManySkipsBlocked(address token) internal {
        _ensureBlocked(token);
        uint256 blockedId = _create(token, creator, 6e6, 2);
        _makeCreatorBlocked(blockedId);
        uint256 goodId = _create(token, alice, 4e6, 1);
        vm.warp(block.timestamp + 1 days);
        uint256[] memory ids = new uint256[](2);
        ids[0] = blockedId;
        ids[1] = goodId;
        vm.prank(stranger);
        uint256 count = kismet.refundMany(ids);
        assertEq(count, 1, "blocked envelope skipped, the other refunded");
        assertEq(uint8(kismet.getEnvelope(blockedId).state), uint8(Kismet.State.Active));
        assertEq(kismet.getEnvelope(blockedId).remainingAmount, 6e6);
        assertEq(uint8(kismet.getEnvelope(goodId).state), uint8(Kismet.State.Refunded));
        assertEq(_bal(token, alice), 4e6);
        assertEq(_bal(token, address(kismet)), 6e6);
    }

    function test_Fork_RefundManySkipsBlockedCreator_USDC() public {
        _refundManySkipsBlocked(USDC);
    }

    function test_Fork_RefundManySkipsBlockedCreator_EURC() public {
        _refundManySkipsBlocked(EURC);
    }

    /// @dev Variant without editing Kismet storage: the creator is blocklisted (in the Arc blocklist double)
    /// after the envelope was created.
    function test_Fork_CreatorBlocklistedAfterCreate_USDC() public {
        uint256 id = _create(USDC, creator, 6e6, 2);
        vm.store(ARC_BLOCKLIST, keccak256(abi.encode(creator, uint256(0))), bytes32(uint256(1)));
        assertTrue(IFiatToken(USDC).isBlacklisted(creator));
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert();
        kismet.refund(id);
        uint256[] memory ids = new uint256[](1);
        ids[0] = id;
        assertEq(kismet.refundMany(ids), 0);
        assertEq(uint8(kismet.getEnvelope(id).state), uint8(Kismet.State.Active));
    }
}
