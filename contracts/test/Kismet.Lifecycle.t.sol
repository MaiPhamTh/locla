// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Kismet} from "../Kismet.sol";
import {KismetTestBase} from "./KismetBase.t.sol";
import {RevertingToken} from "./mocks/RevertingToken.sol";
import {FeeOnTransferToken} from "./mocks/FeeOnTransferToken.sol";

/// @dev cancel, extend, topUp, refund and refundMany.
contract KismetLifecycleTest is KismetTestBase {
    RevertingToken internal rev;
    address internal creator2 = makeAddr("creator2");

    function setUp() public override {
        super.setUp();
        rev = new RevertingToken();
        address[] memory tokens = new address[](3);
        tokens[0] = address(usdc);
        tokens[1] = address(eurc);
        tokens[2] = address(rev);
        kismet = new Kismet(tokens);
        address[2] memory users = [creator, creator2];
        for (uint256 i = 0; i < 2; ++i) {
            usdc.mint(users[i], 1e15);
            rev.mint(users[i], 1e15);
            vm.startPrank(users[i]);
            usdc.approve(address(kismet), type(uint256).max);
            rev.approve(address(kismet), type(uint256).max);
            vm.stopPrank();
        }
    }

    function _createRev(address who, uint128 total) internal returns (uint256 id) {
        Kismet.CreateParams memory p = _params(total, 1, Kismet.Split.Equal);
        p.token = address(rev);
        vm.prank(who);
        id = kismet.createEnvelope(p);
    }

    // ================================================================ cancel

    function test_Cancel_ReturnsFullRemainingAndEmits() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint256 before = usdc.balanceOf(creator);
        vm.expectEmit(true, true, false, true, address(kismet));
        emit Kismet.EnvelopeCancelled(id, creator, 30e6);
        vm.prank(creator);
        kismet.cancel(id);
        assertEq(usdc.balanceOf(creator) - before, 30e6);
        assertEq(usdc.balanceOf(address(kismet)), 0);
        Kismet.Envelope memory e = _env(id);
        assertEq(uint8(e.state), uint8(Kismet.State.Cancelled));
        assertEq(e.remainingAmount, 0);
    }

    function test_Cancel_OnlyCreator() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        address[3] memory callers = [alice, stranger, signer];
        for (uint256 i = 0; i < 3; ++i) {
            vm.expectRevert(Kismet.NotCreator.selector);
            vm.prank(callers[i]);
            kismet.cancel(id);
        }
        assertEq(uint8(_env(id).state), uint8(Kismet.State.Active));
    }

    function test_Cancel_RejectedOnceAnyClaimExists() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        _claim(id, alice);
        vm.expectRevert(Kismet.ClaimsExist.selector);
        vm.prank(creator);
        kismet.cancel(id);
    }

    function test_Cancel_IsTerminal() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        vm.prank(creator);
        kismet.cancel(id);
        bytes memory sig = _sign(signerKey, id, alice);
        vm.startPrank(creator);
        vm.expectRevert(Kismet.NotActive.selector);
        kismet.cancel(id);
        vm.expectRevert(Kismet.NotActive.selector);
        kismet.extend(id, uint64(block.timestamp + 30 days));
        vm.expectRevert(Kismet.NotActive.selector);
        kismet.topUp(id, 1e6, 0);
        vm.expectRevert(Kismet.NotActive.selector);
        kismet.revokeCode(id, signer, MIN, new bytes32[](0));
        vm.stopPrank();
        vm.expectRevert(Kismet.NotActive.selector);
        kismet.claim(id, alice, SEED, sig);
        vm.expectRevert(Kismet.NotActive.selector);
        kismet.claimLocked(id);
        vm.warp(block.timestamp + 30 days);
        vm.expectRevert(Kismet.NotActive.selector);
        kismet.refund(id);
        uint256[] memory ids = new uint256[](1);
        ids[0] = id;
        assertEq(kismet.refundMany(ids), 0);
        assertEq(uint8(_env(id).state), uint8(Kismet.State.Cancelled));
    }

    function test_Cancel_UnknownEnvelope() public {
        vm.expectRevert(Kismet.UnknownEnvelope.selector);
        vm.prank(creator);
        kismet.cancel(7);
    }

    function test_Cancel_LockedAndAfterExpiryWithoutClaims() public {
        uint256 id = _createLocked(4e6, alice);
        vm.warp(_env(id).expiry + 1); // spec: cancel only needs "no claim yet", not "not expired"
        uint256 before = usdc.balanceOf(creator);
        vm.prank(creator);
        kismet.cancel(id);
        assertEq(usdc.balanceOf(creator) - before, 4e6);
    }

    function test_Cancel_BlocklistedCreatorCannotCancelOut() public {
        uint256 id = _createRev(creator, 5e6);
        rev.setBlocked(creator);
        vm.expectRevert();
        vm.prank(creator);
        kismet.cancel(id);
        assertEq(uint8(_env(id).state), uint8(Kismet.State.Active));
        assertEq(_env(id).remainingAmount, 5e6);
        assertEq(rev.balanceOf(address(kismet)), 5e6);
    }

    // ================================================================ extend

    function test_Extend_RaisesExpiryAndEmits() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint64 oldExpiry = _env(id).expiry;
        uint64 newExpiry = oldExpiry + 10 days;
        vm.expectEmit(true, false, false, true, address(kismet));
        emit Kismet.EnvelopeExtended(id, newExpiry);
        vm.prank(creator);
        kismet.extend(id, newExpiry);
        assertEq(_env(id).expiry, newExpiry);
        vm.warp(oldExpiry + 1);
        _claim(id, alice); // claim now succeeds past the original expiry
    }

    function test_Extend_OnlyCreator() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint64 later = uint64(block.timestamp + 10 days);
        vm.expectRevert(Kismet.NotCreator.selector);
        vm.prank(stranger);
        kismet.extend(id, later);
    }

    function test_Extend_CannotShortenOrKeepSame() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint64 current = _env(id).expiry;
        vm.startPrank(creator);
        vm.expectPartialRevert(Kismet.InvalidExpiry.selector);
        kismet.extend(id, current);
        vm.expectPartialRevert(Kismet.InvalidExpiry.selector);
        kismet.extend(id, current - 1);
        vm.expectPartialRevert(Kismet.InvalidExpiry.selector);
        kismet.extend(id, uint64(block.timestamp + 1));
        vm.stopPrank();
    }

    function test_Extend_CappedAt365DaysFromNow() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint64 cap = uint64(block.timestamp + 365 days);
        vm.startPrank(creator);
        vm.expectPartialRevert(Kismet.InvalidExpiry.selector);
        kismet.extend(id, cap + 1);
        vm.expectPartialRevert(Kismet.InvalidExpiry.selector);
        kismet.extend(id, type(uint64).max);
        kismet.extend(id, cap);
        // the cap moves with time: one day later the horizon is one day further
        vm.warp(block.timestamp + 1 days);
        vm.expectPartialRevert(Kismet.InvalidExpiry.selector);
        kismet.extend(id, cap); // not an increase
        kismet.extend(id, cap + 1 days);
        vm.stopPrank();
    }

    function test_Extend_CannotReviveExpiredEnvelope() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint64 expiry = _env(id).expiry;
        vm.warp(expiry - 1);
        uint256 snap = vm.snapshotState();
        vm.prank(creator);
        kismet.extend(id, expiry + 1 days); // last second still fine
        vm.revertToState(snap);
        vm.warp(expiry);
        uint64 later = expiry + 1 days;
        vm.expectRevert(Kismet.Expired.selector);
        vm.prank(creator);
        kismet.extend(id, later);
        _tryClaimReverts(id, alice, Kismet.Expired.selector);
    }

    function test_Extend_CannotReviveWindowEndedTimedEnvelope() public {
        uint256 id = _createTimed(30e6, 3, 600, uint64(block.timestamp + 3 days));
        _claim(id, alice);
        vm.warp(T0 + 600);
        uint64 later = uint64(block.timestamp + 5 days);
        vm.expectRevert(Kismet.Expired.selector);
        vm.prank(creator);
        kismet.extend(id, later);
        _tryClaimReverts(id, bob, Kismet.Expired.selector);
    }

    function test_Extend_TimedWindowStillLimitsEffectiveExpiry() public {
        uint256 id = _createTimed(30e6, 3, 600, uint64(block.timestamp + 3 days));
        _claim(id, alice);
        vm.prank(creator);
        kismet.extend(id, uint64(block.timestamp + 10 days));
        assertEq(kismet.effectiveExpiry(id), T0 + 600);
    }

    // ================================================================ topUp

    function test_TopUp_AddsAmountAndSlots() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint256 before = usdc.balanceOf(creator);
        vm.expectEmit(true, false, false, true, address(kismet));
        emit Kismet.EnvelopeToppedUp(id, 20e6, 2);
        vm.prank(creator);
        kismet.topUp(id, 20e6, 2);
        assertEq(before - usdc.balanceOf(creator), 20e6);
        Kismet.Envelope memory e = _env(id);
        assertEq(e.totalAmount, 50e6);
        assertEq(e.remainingAmount, 50e6);
        assertEq(e.slots, 5);
        assertEq(usdc.balanceOf(address(kismet)), 50e6);
        assertEq(_paid(id, alice), 10e6, "equal split now 50/5");
    }

    function _paid(uint256 id, address who) internal returns (uint256) {
        uint256 before = usdc.balanceOf(who);
        _claim(id, who);
        return usdc.balanceOf(who) - before;
    }

    function test_TopUp_OnlyAmountOrOnlySlots() public {
        uint256 id = _createShared(10 * MIN, 2, Kismet.Split.Equal);
        vm.startPrank(creator);
        kismet.topUp(id, 5e6, 0);
        assertEq(_env(id).slots, 2);
        kismet.topUp(id, 0, 3);
        vm.stopPrank();
        assertEq(_env(id).slots, 5);
        assertEq(_env(id).totalAmount, 10 * MIN + 5e6);
    }

    function test_TopUp_EmptyRejected() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        vm.expectRevert(Kismet.EmptyTopUp.selector);
        vm.prank(creator);
        kismet.topUp(id, 0, 0);
    }

    function test_TopUp_OnlyCreator() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        usdc.mint(stranger, 1e6);
        vm.prank(stranger);
        usdc.approve(address(kismet), 1e6);
        vm.expectRevert(Kismet.NotCreator.selector);
        vm.prank(stranger);
        kismet.topUp(id, 1e6, 0);
    }

    function test_TopUp_SharedOnly() public {
        uint256 locked = _createLocked(1e6, alice);
        CodeSet memory c = _createCodes(2);
        vm.startPrank(creator);
        vm.expectRevert(Kismet.InvalidKind.selector);
        kismet.topUp(locked, 1e6, 0);
        vm.expectRevert(Kismet.InvalidKind.selector);
        kismet.topUp(c.id, 1e6, 0);
        vm.stopPrank();
    }

    function test_TopUp_OnlyBeforeEffectiveExpiry() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint64 expiry = _env(id).expiry;
        vm.warp(expiry);
        vm.expectRevert(Kismet.Expired.selector);
        vm.prank(creator);
        kismet.topUp(id, 1e6, 0);
        uint256 timed = _createTimed(30e6, 3, 600, uint64(block.timestamp + 3 days));
        _claim(timed, alice);
        vm.warp(block.timestamp + 600);
        vm.expectRevert(Kismet.Expired.selector);
        vm.prank(creator);
        kismet.topUp(timed, 1e6, 0);
    }

    function test_TopUp_SlotCapAndPerSlotMinimum() public {
        uint256 id = _createShared(499 * MIN, 499, Kismet.Split.Equal);
        vm.startPrank(creator);
        vm.expectRevert(Kismet.InvalidSlots.selector);
        kismet.topUp(id, 1e6, 2);
        // one more slot without extra funds breaks the per-slot minimum
        vm.expectPartialRevert(Kismet.InsufficientAmount.selector);
        kismet.topUp(id, 0, 1);
        vm.expectPartialRevert(Kismet.InsufficientAmount.selector);
        kismet.topUp(id, MIN - 1, 1);
        kismet.topUp(id, MIN, 1); // exactly the minimum for the new spot
        vm.stopPrank();
        assertEq(_env(id).slots, 500);
    }

    function test_TopUp_AfterAllSlotsClaimedCanReopen() public {
        uint256 id = _createShared(2 * MIN, 2, Kismet.Split.Equal);
        _claim(id, alice);
        _claim(id, bob);
        _tryClaimReverts(id, carol, Kismet.NoSlotsLeft.selector);
        vm.prank(creator);
        kismet.topUp(id, MIN, 1);
        assertEq(_paid(id, carol), MIN);
    }

    function test_TopUp_FullyClaimedWithoutExtraSlotsRejected() public {
        uint256 id = _createShared(2 * MIN, 2, Kismet.Split.Equal);
        _claim(id, alice);
        _claim(id, bob);
        uint256 balBefore = usdc.balanceOf(address(kismet));
        vm.startPrank(creator);
        vm.expectRevert(Kismet.NoSlotsLeft.selector);
        kismet.topUp(id, 5e6, 0);
        vm.stopPrank();
        assertEq(usdc.balanceOf(address(kismet)), balBefore, "no funds moved");
        assertEq(_env(id).slots, 2);
        assertEq(_env(id).remainingAmount, 0);
    }

    function test_TopUp_PartiallyClaimedWithoutExtraSlotsStillWorks() public {
        uint256 id = _createShared(3 * MIN, 3, Kismet.Split.Equal);
        _claim(id, alice);
        vm.prank(creator);
        kismet.topUp(id, MIN, 0);
        assertEq(_env(id).slots, 3);
        assertEq(_env(id).remainingAmount, 3 * MIN);
    }

    function test_TopUp_FullyClaimedWithOneExtraSlotReopens() public {
        uint256 id = _createShared(2 * MIN, 2, Kismet.Split.Equal);
        _claim(id, alice);
        _claim(id, bob);
        vm.prank(creator);
        vm.expectPartialRevert(Kismet.InsufficientAmount.selector);
        kismet.topUp(id, MIN - 1, 1); // the new spot still needs the per-slot minimum
        vm.expectEmit(true, false, false, true, address(kismet));
        emit Kismet.EnvelopeToppedUp(id, MIN + 7, 1);
        vm.prank(creator);
        kismet.topUp(id, MIN + 7, 1);
        assertEq(_env(id).slots, 3);
        assertEq(_paid(id, carol), MIN + 7, "the re-opened spot takes the whole top-up");
        assertEq(_env(id).remainingAmount, 0);
    }

    function test_TopUp_LuckyStaysValid() public {
        uint256 id = _createShared(40e6, 4, Kismet.Split.Lucky);
        uint256 got = _paidLucky(id, alice);
        assertGe(got, MIN);
        vm.prank(creator);
        kismet.topUp(id, 10e6, 3);
        Kismet.Envelope memory e = _env(id);
        assertEq(e.slots, 7);
        uint256 sum = got;
        for (uint256 i = 0; i < 6; ++i) {
            uint256 p = _paidLucky(id, address(uint160(0x500 + i)));
            assertGe(p, MIN, "every spot keeps at least the minimum after top-up");
            sum += p;
        }
        assertEq(sum, 50e6);
        assertEq(usdc.balanceOf(address(kismet)), 0);
    }

    function _paidLucky(uint256 id, address who) internal returns (uint256) {
        return _paid(id, who); // _claim passes the committed SEED
    }

    function testFuzz_TopUp_KeepsPerSlotMinimum(uint16 slots, uint16 claims, uint128 extraAmount, uint16 extraSlots, bool lucky)
        public
    {
        slots = uint16(bound(slots, 1, 40));
        claims = uint16(bound(claims, 0, slots));
        extraAmount = uint128(bound(extraAmount, 0, 40 * uint256(MIN)));
        // a fully claimed envelope must gain at least one slot, otherwise topUp reverts NoSlotsLeft
        // (covered by the dedicated test below); this fuzz test only covers valid top-ups.
        extraSlots = uint16(bound(extraSlots, claims == slots ? 1 : 0, 40));
        uint256 id = _createShared(uint128(uint256(slots) * MIN + 12_345), slots, lucky ? Kismet.Split.Lucky : Kismet.Split.Equal);
        for (uint256 i = 0; i < claims; ++i) {
            _claim(id, address(uint160(0x900 + i)));
        }
        Kismet.Envelope memory e = _env(id);
        uint256 newSlots = uint256(slots) + extraSlots;
        assertGt(newSlots, claims, "fuzz inputs keep at least one free spot");
        bool ok = !(extraAmount == 0 && extraSlots == 0) && newSlots <= 500
            && uint256(e.remainingAmount) + extraAmount >= (newSlots - claims) * uint256(MIN);
        vm.prank(creator);
        if (!ok) vm.expectRevert();
        kismet.topUp(id, extraAmount, extraSlots);
        if (!ok) return;
        // drain: every remaining spot receives at least the minimum and the total is exact
        uint256 paidOut = e.totalAmount - e.remainingAmount;
        uint256 sum = paidOut;
        for (uint256 i = claims; i < newSlots; ++i) {
            uint256 p = _paid(id, address(uint160(0x900 + i)));
            assertGe(p, MIN);
            sum += p;
        }
        assertEq(_env(id).remainingAmount, 0);
        assertEq(sum, uint256(e.totalAmount) + extraAmount);
    }

    function test_TopUp_FeeOnTransferRejected() public {
        FeeOnTransferToken fee = new FeeOnTransferToken(0);
        address[] memory tokens = new address[](1);
        tokens[0] = address(fee);
        Kismet k = new Kismet(tokens);
        fee.mint(creator, 1e9);
        vm.prank(creator);
        fee.approve(address(k), type(uint256).max);
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.token = address(fee);
        vm.prank(creator);
        uint256 id = k.createEnvelope(p);
        fee.setFeeBps(100);
        vm.expectRevert(abi.encodeWithSelector(Kismet.DepositMismatch.selector, address(fee), 1e6, 990_000));
        vm.prank(creator);
        k.topUp(id, 1e6, 0);
    }

    // ================================================================ refund

    function test_Refund_AnyoneCallsFundsGoToCreator() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        vm.warp(_env(id).expiry);
        uint256 creatorBefore = usdc.balanceOf(creator);
        vm.expectEmit(true, true, true, true, address(kismet));
        emit Kismet.EnvelopeRefunded(id, creator, stranger, 30e6);
        vm.prank(stranger);
        kismet.refund(id);
        assertEq(usdc.balanceOf(creator) - creatorBefore, 30e6);
        assertEq(usdc.balanceOf(stranger), 0);
        Kismet.Envelope memory e = _env(id);
        assertEq(uint8(e.state), uint8(Kismet.State.Refunded));
        assertEq(e.remainingAmount, 0);
    }

    function test_Refund_EarlyRejectedBoundaryExact() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint64 expiry = _env(id).expiry;
        vm.expectRevert(Kismet.NotExpired.selector);
        kismet.refund(id);
        vm.warp(expiry - 1);
        vm.expectRevert(Kismet.NotExpired.selector);
        kismet.refund(id);
        vm.warp(expiry);
        kismet.refund(id);
    }

    function test_Refund_DoubleRejected() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        vm.warp(_env(id).expiry);
        kismet.refund(id);
        vm.expectRevert(Kismet.NotActive.selector);
        kismet.refund(id);
        _tryClaimReverts(id, alice, Kismet.NotActive.selector);
        vm.expectRevert(Kismet.NotActive.selector);
        vm.prank(creator);
        kismet.cancel(id);
    }

    function test_Refund_NothingToRefund() public {
        uint256 id = _createShared(2e6, 1, Kismet.Split.Equal);
        _claim(id, alice);
        vm.warp(_env(id).expiry);
        vm.expectRevert(Kismet.NothingToRefund.selector);
        kismet.refund(id);
    }

    function test_Refund_ReturnsOnlyUnclaimedAfterPartialClaims() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        _claim(id, alice);
        vm.warp(_env(id).expiry);
        uint256 before = usdc.balanceOf(creator);
        kismet.refund(id);
        assertEq(usdc.balanceOf(creator) - before, 20e6);
        assertEq(usdc.balanceOf(alice), 10e6);
    }

    function test_Refund_UnknownEnvelope() public {
        vm.expectRevert(Kismet.UnknownEnvelope.selector);
        kismet.refund(5);
    }

    function test_Refund_BlocklistedCreatorFailsButFundsStayRecoverable() public {
        uint256 id = _createRev(creator, 5e6);
        vm.warp(_env(id).expiry);
        rev.setBlocked(creator);
        vm.expectRevert();
        kismet.refund(id);
        Kismet.Envelope memory e = _env(id);
        assertEq(uint8(e.state), uint8(Kismet.State.Active));
        assertEq(e.remainingAmount, 5e6);
        rev.setBlocked(address(0));
        kismet.refund(id);
        assertEq(uint8(_env(id).state), uint8(Kismet.State.Refunded));
    }

    // ================================================================ refundMany

    function test_RefundMany_SkipsIneligibleAndReturnsCount() public {
        uint256 expired1 = _createShared(10e6, 1, Kismet.Split.Equal);
        uint256 cancelled = _createShared(10e6, 1, Kismet.Split.Equal);
        uint256 claimedOut = _createShared(2e6, 1, Kismet.Split.Equal);
        uint256 expired2 = _createLocked(3e6, alice);
        vm.prank(creator);
        kismet.cancel(cancelled);
        _claim(claimedOut, alice);
        uint256 later = _createTimed(10e6, 1, 0, uint64(block.timestamp + 30 days));
        vm.warp(T0 + 7 days);
        uint256[] memory ids = new uint256[](8);
        ids[0] = expired1;
        ids[1] = cancelled; // not active
        ids[2] = claimedOut; // nothing to refund
        ids[3] = later; // not yet expired
        ids[4] = 12345; // unknown
        ids[5] = expired2;
        ids[6] = expired1; // duplicate in the same batch
        ids[7] = 0; // unknown
        uint256 before = usdc.balanceOf(creator);
        vm.expectEmit(true, true, true, true, address(kismet));
        emit Kismet.EnvelopeRefunded(expired1, creator, stranger, 10e6);
        vm.expectEmit(true, true, true, true, address(kismet));
        emit Kismet.EnvelopeRefunded(expired2, creator, stranger, 3e6);
        vm.prank(stranger);
        uint256 count = kismet.refundMany(ids);
        assertEq(count, 2);
        assertEq(usdc.balanceOf(creator) - before, 13e6);
        assertEq(uint8(_env(expired1).state), uint8(Kismet.State.Refunded));
        assertEq(uint8(_env(expired2).state), uint8(Kismet.State.Refunded));
        assertEq(uint8(_env(later).state), uint8(Kismet.State.Active));
        assertEq(_env(later).remainingAmount, 10e6);
        assertEq(uint8(_env(cancelled).state), uint8(Kismet.State.Cancelled));
        assertEq(usdc.balanceOf(stranger), 0);
    }

    function test_RefundMany_SkipsCreatorWhoseTransferReverts() public {
        uint256 blockedId = _createRev(creator, 4e6);
        uint256 goodId = _createRev(creator2, 6e6);
        uint256 usdcId = _createShared(1e6, 1, Kismet.Split.Equal); // same creator as blockedId, other token
        vm.warp(T0 + 7 days);
        rev.setBlocked(creator);
        uint256[] memory ids = new uint256[](3);
        ids[0] = blockedId;
        ids[1] = goodId;
        ids[2] = usdcId;
        uint256 count = kismet.refundMany(ids);
        assertEq(count, 2, "blocked envelope skipped, the rest refunded");
        assertEq(uint8(_env(blockedId).state), uint8(Kismet.State.Active));
        assertEq(_env(blockedId).remainingAmount, 4e6, "skipped envelope not half-updated");
        assertEq(uint8(_env(goodId).state), uint8(Kismet.State.Refunded));
        assertEq(uint8(_env(usdcId).state), uint8(Kismet.State.Refunded));
        assertEq(rev.balanceOf(address(kismet)), 4e6);
    }

    function test_RefundMany_BatchLimit() public {
        uint256[] memory ids = new uint256[](51);
        vm.expectRevert(Kismet.RefundBatchTooLarge.selector);
        kismet.refundMany(ids);
        assertEq(kismet.refundMany(new uint256[](0)), 0);
        assertEq(kismet.MAX_REFUND_BATCH(), 50);
    }

    function test_RefundMany_FiftyEligibleAllRefunded() public {
        uint256[] memory ids = new uint256[](50);
        for (uint256 i = 0; i < 50; ++i) {
            ids[i] = _createShared(MIN, 1, Kismet.Split.Equal);
        }
        vm.warp(T0 + 7 days);
        uint256 before = usdc.balanceOf(creator);
        assertEq(kismet.refundMany(ids), 50);
        assertEq(usdc.balanceOf(creator) - before, 50 * uint256(MIN));
        assertEq(usdc.balanceOf(address(kismet)), 0);
        assertEq(kismet.refundMany(ids), 0, "second pass finds nothing eligible");
    }

    function test_RefundMany_RespectsTimedWindow() public {
        uint256 id = _createTimed(30e6, 3, 600, uint64(block.timestamp + 3 days));
        _claim(id, alice);
        uint256[] memory ids = new uint256[](1);
        ids[0] = id;
        vm.warp(T0 + 599);
        assertEq(kismet.refundMany(ids), 0);
        vm.warp(T0 + 600);
        assertEq(kismet.refundMany(ids), 1);
    }
}
