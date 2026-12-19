// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Kismet} from "../Kismet.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {RevertingToken} from "./mocks/RevertingToken.sol";
import {KismetHandler} from "./handlers/KismetHandler.sol";

/// forge-config: default.invariant.runs = 64
/// forge-config: default.invariant.depth = 100
/// forge-config: default.invariant.fail-on-revert = false
contract KismetInvariantTest is Test {
    Kismet internal kismet;
    KismetHandler internal handler;
    MockERC20 internal usdc;
    MockERC20 internal eurc;
    RevertingToken internal rev;
    address[] internal tokens;

    function setUp() public {
        vm.warp(1_700_000_000);
        usdc = new MockERC20("Mock USDC", "mUSDC", 6);
        eurc = new MockERC20("Mock EURC", "mEURC", 6);
        rev = new RevertingToken();
        tokens.push(address(usdc));
        tokens.push(address(eurc));
        tokens.push(address(rev));
        kismet = new Kismet(tokens);
        handler = new KismetHandler(kismet, address(usdc), address(eurc), rev);
        targetContract(address(handler));
        bytes4[] memory sel = new bytes4[](14);
        sel[0] = KismetHandler.createShared.selector;
        sel[1] = KismetHandler.createLocked.selector;
        sel[2] = KismetHandler.createPerCode.selector;
        sel[3] = KismetHandler.claimShared.selector;
        sel[4] = KismetHandler.claimLocked.selector;
        sel[5] = KismetHandler.claimCode.selector;
        sel[6] = KismetHandler.revokeCode.selector;
        sel[7] = KismetHandler.cancel.selector;
        sel[8] = KismetHandler.refund.selector;
        sel[9] = KismetHandler.refundMany.selector;
        sel[10] = KismetHandler.topUp.selector;
        sel[11] = KismetHandler.extend.selector;
        sel[12] = KismetHandler.warp.selector;
        sel[13] = KismetHandler.setBlocked.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sel}));
    }

    // ---------------------------------------------------------------- S1

    /// @dev For every token the contract holds at least the sum of remainingAmount of its envelopes.
    function invariant_S1_BalanceCoversRemaining() public view {
        for (uint256 t = 0; t < tokens.length; ++t) {
            uint256 sum;
            for (uint256 id = 1; id < kismet.nextEnvelopeId(); ++id) {
                Kismet.Envelope memory e = kismet.getEnvelope(id);
                if (e.token == tokens[t]) sum += e.remainingAmount;
            }
            uint256 bal = MockERC20(tokens[t]).balanceOf(address(kismet));
            assertGe(bal, sum, "contract balance < sum of remaining");
            assertEq(bal, sum, "stray or missing funds (no mistaken transfers happen in this model)");
        }
    }

    // ---------------------------------------------------------------- S2

    function invariant_S2_CountsAndAmountsBounded() public view {
        for (uint256 id = 1; id < kismet.nextEnvelopeId(); ++id) {
            Kismet.Envelope memory e = kismet.getEnvelope(id);
            assertLe(e.claimedCount, e.slots, "claimedCount > slots");
            assertLe(e.claimedCount + e.revokedCount, e.slots, "claimed + revoked > slots");
            assertLe(e.remainingAmount, e.totalAmount, "remaining > total");
            if (handler.metaKind(id) != Kismet.Kind.PerCode) {
                uint256 claimers;
                for (uint256 a = 3; a < 8; ++a) {
                    if (kismet.hasClaimed(id, handler.actors(a))) ++claimers;
                }
                assertEq(claimers, e.claimedCount, "claimed flags disagree with claimedCount");
            }
        }
        assertLe(handler.maxClaimsPerPair(), 1, "an (envelope, recipient) pair claimed twice");
    }

    // ---------------------------------------------------------------- S3

    function invariant_S3_CodeUsedAtMostOnce() public view {
        for (uint256 id = 1; id < kismet.nextEnvelopeId(); ++id) {
            if (handler.metaKind(id) != Kismet.Kind.PerCode) continue;
            Kismet.Envelope memory e = kismet.getEnvelope(id);
            uint256 claimed;
            uint256 revoked;
            for (uint256 i = 0; i < handler.codeCount(id); ++i) {
                address s = handler.codeSignerAt(i);
                uint256 c = handler.codeClaims(id, s);
                uint256 r = handler.codeRevokes(id, s);
                assertLe(c + r, 1, "code used twice");
                Kismet.CodeState st = kismet.codeStatus(id, s);
                assertEq(uint8(st), c == 1 ? 1 : (r == 1 ? 2 : 0));
                claimed += c;
                revoked += r;
            }
            assertEq(claimed, e.claimedCount);
            assertEq(revoked, e.revokedCount);
        }
    }

    // ---------------------------------------------------------------- S4

    function invariant_S4_TerminalStatesNeverChange() public view {
        assertFalse(handler.terminalViolated(), "a Cancelled/Refunded envelope changed state");
        for (uint256 id = 1; id < kismet.nextEnvelopeId(); ++id) {
            Kismet.Envelope memory e = kismet.getEnvelope(id);
            if (e.state != Kismet.State.Active) assertEq(e.remainingAmount, 0, "terminal envelope holds funds");
        }
    }

    // ---------------------------------------------------------------- S5

    /// @dev Only creators (cancel/refund/revoke) and the validated recipient ever receive funds;
    /// the outsider (a caller of everything) never does, and no token is created or lost.
    function invariant_S5_FundsOnlyToCreatorOrValidRecipient() public view {
        assertFalse(handler.misdirected(), "a transfer reached an unexpected account");
        for (uint256 t = 0; t < tokens.length; ++t) {
            MockERC20 token = MockERC20(tokens[t]);
            assertEq(token.balanceOf(handler.actors(8)), 0, "outsider received funds");
            uint256 total = token.balanceOf(address(kismet));
            for (uint256 a = 0; a < 9; ++a) {
                total += token.balanceOf(handler.actors(a));
            }
            assertEq(total, handler.minted(tokens[t]), "tokens leaked out of the actor set");
        }
    }

    /// @dev Per envelope: deposited == paid out + returned to creator + still remaining.
    function invariant_S5_PerEnvelopeConservation() public view {
        for (uint256 id = 1; id < kismet.nextEnvelopeId(); ++id) {
            Kismet.Envelope memory e = kismet.getEnvelope(id);
            assertEq(
                uint256(e.totalAmount), handler.paid(id) + handler.returned(id) + e.remainingAmount, "envelope leaks"
            );
        }
    }

    // ---------------------------------------------------------------- non-vacuity

    /// @dev Scripted run through the handler: every action type succeeds at least once.
    function test_Handler_ExercisesEveryPath() public {
        handler.createShared(0, 0, 3e7, 3, true, 0);
        handler.createLocked(1, 1, 2e6, 0);
        handler.createPerCode(770, 0, 0); // 3 codes
        handler.createShared(3, 1, 3e7, 4, false, 0);
        handler.createShared(4, 0, 3e7, 4, false, 0);
        handler.claimShared(0, 0, 0);
        handler.claimShared(0, 1, 1);
        handler.claimLocked(1, 4);
        handler.claimCode(2, 0, 1, 0);
        handler.claimCode(2, 1, 1, 8);
        handler.revokeCode(2, 2, 1);
        handler.topUp(3, 1e6, 1);
        handler.extend(3, 5 days);
        handler.cancel(4, 1);
        handler.createShared(7, 1, 2e7, 2, false, 0);
        handler.warp(41 days, 0);
        handler.refund(0, 8);
        for (uint256 i = 0; i < 6; ++i) {
            handler.refundMany(i, 8);
        }
        assertGe(handler.nCreate(), 5);
        assertGe(handler.nClaim(), 5);
        assertGe(handler.nRevoke(), 1);
        assertGe(handler.nTopUp(), 1);
        assertGe(handler.nExtend(), 1);
        assertGe(handler.nCancel(), 1);
        assertGe(handler.nRefund(), 1);
        assertGe(handler.nRefundMany(), 1);
        // and the invariants hold on that state
        invariant_S1_BalanceCoversRemaining();
        invariant_S2_CountsAndAmountsBounded();
        invariant_S3_CodeUsedAtMostOnce();
        invariant_S4_TerminalStatesNeverChange();
        invariant_S5_FundsOnlyToCreatorOrValidRecipient();
        invariant_S5_PerEnvelopeConservation();
    }

    function test_Handler_BlocklistedRecipientAndCreatorPaths() public {
        // rev token (index 2): a blocked recipient fails alone; a blocked creator cannot be refunded
        handler.createLocked(0, 2, 2e6, 0); // locked to actors[3 + 2%5] = actors[5]
        handler.createShared(1, 2, 3e7, 2, false, 0);
        handler.setBlocked(6); // actors[5]
        handler.claimLocked(0, 0);
        assertEq(handler.nClaim(), 0, "blocked recipient cannot be paid");
        handler.setBlocked(0);
        handler.claimLocked(0, 0);
        assertEq(handler.nClaim(), 1);
        handler.setBlocked(2); // creator actors[1]
        handler.warp(41 days, 0);
        handler.refund(1, 8);
        assertEq(handler.nRefund(), 0, "blocked creator cannot be refunded");
        handler.setBlocked(0);
        handler.refund(1, 8);
        assertEq(handler.nRefund(), 1);
        invariant_S1_BalanceCoversRemaining();
        invariant_S5_PerEnvelopeConservation();
    }
}
