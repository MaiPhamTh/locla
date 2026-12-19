// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Kismet} from "../Kismet.sol";
import {KismetTestBase} from "./KismetBase.t.sol";

/// @dev claim (Shared, Equal + Lucky), claimLocked and Timed windows for Shared envelopes.
contract KismetClaimTest is KismetTestBase {
    uint256 internal constant SECP_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;

    function _claimWith(uint256 id, address recipient, bytes32 seed) internal {
        bytes memory sig = _sign(signerKey, id, recipient);
        vm.prank(stranger);
        kismet.claim(id, recipient, seed, sig);
    }

    function _paid(uint256 id, address recipient, bytes32 seed) internal returns (uint256) {
        uint256 before = usdc.balanceOf(recipient);
        _claimWith(id, recipient, seed);
        return usdc.balanceOf(recipient) - before;
    }

    /// @dev Spec formula for the Lucky payout.
    function _luckyModel(uint256 remaining, uint256 slotsLeft, uint256 claimedCount, bytes32 seed)
        internal
        pure
        returns (uint256)
    {
        if (slotsLeft == 1) return remaining;
        uint256 cap = 2 * remaining / slotsLeft;
        uint256 reserved = remaining - (slotsLeft - 1) * uint256(MIN);
        if (cap > reserved) cap = reserved;
        uint256 rnd = uint256(keccak256(abi.encode(seed, claimedCount)));
        return MIN + rnd % (cap - MIN + 1);
    }

    function _recipient(uint256 i) internal pure returns (address) {
        return address(uint160(0x100000 + i));
    }

    // ================================================================ happy paths

    function test_Claim_EqualPaysRecipientAndEmits() public {
        uint256 id = _createShared(90e6, 3, Kismet.Split.Equal);
        vm.expectEmit(true, true, false, true, address(kismet));
        emit Kismet.EnvelopeClaimed(id, alice, 30e6);
        _claim(id, alice);
        assertEq(usdc.balanceOf(alice), 30e6);
        assertEq(usdc.balanceOf(stranger), 0, "submitter gets nothing");
        assertTrue(kismet.hasClaimed(id, alice));
        assertFalse(kismet.hasClaimed(id, bob));
        Kismet.Envelope memory e = _env(id);
        assertEq(e.claimedCount, 1);
        assertEq(e.remainingAmount, 60e6);
        assertEq(uint8(e.state), uint8(Kismet.State.Active));
    }

    function test_Claim_EqualLastSpotTakesRemainder() public {
        uint256 id = _createShared(10_000_001, 3, Kismet.Split.Equal);
        assertEq(_paid(id, alice, SEED), 3_333_333);
        assertEq(_paid(id, bob, SEED), 3_333_334);
        assertEq(_paid(id, carol, SEED), 3_333_334);
        assertEq(_env(id).remainingAmount, 0);
        assertEq(usdc.balanceOf(address(kismet)), 0);
    }

    function test_Claim_EqualIgnoresSeedArgument() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        assertEq(_paid(id, alice, bytes32(uint256(1234))), 10e6);
    }

    function test_Claim_LuckyWrongSeedRejected() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Lucky);
        bytes memory sig = _sign(signerKey, id, alice);
        vm.expectRevert(Kismet.InvalidSeed.selector);
        kismet.claim(id, alice, keccak256("wrong"), sig);
        vm.expectRevert(Kismet.InvalidSeed.selector);
        kismet.claim(id, alice, bytes32(0), sig);
        assertEq(_paid(id, alice, SEED) >= MIN, true);
    }

    function test_Claim_LuckyMatchesSpecFormulaAndSumsToTotal() public {
        uint128 total = 77_777_777;
        uint256 id = _createShared(total, 7, Kismet.Split.Lucky);
        uint256 sum;
        for (uint256 i = 0; i < 7; ++i) {
            Kismet.Envelope memory e = _env(id);
            uint256 expected = _luckyModel(e.remainingAmount, 7 - i, i, SEED);
            uint256 got = _paid(id, _recipient(i), SEED);
            assertEq(got, expected, "payout follows the spec formula");
            assertGe(got, MIN);
            sum += got;
        }
        assertEq(sum, total);
        assertEq(_env(id).remainingAmount, 0);
        assertEq(usdc.balanceOf(address(kismet)), 0);
    }

    function test_Claim_LuckyPayoutIndependentOfRecipient() public {
        uint256 a = _createShared(50e6, 4, Kismet.Split.Lucky);
        uint256 b = _createShared(50e6, 4, Kismet.Split.Lucky);
        for (uint256 i = 0; i < 4; ++i) {
            uint256 pa = _paid(a, _recipient(i), SEED);
            uint256 pb = _paid(b, _recipient(100 + 3 * i), SEED);
            assertEq(pa, pb);
        }
    }

    function test_Claim_MaxSlotsEqualAndLucky() public {
        uint256 eq = _createShared(500 * MIN + 499, 500, Kismet.Split.Equal);
        uint256 lk = _createShared(500 * MIN + 499, 500, Kismet.Split.Lucky);
        uint256 sumEq;
        uint256 sumLk;
        for (uint256 i = 0; i < 500; ++i) {
            sumEq += _paid(eq, _recipient(i), SEED);
            sumLk += _paid(lk, _recipient(i), SEED);
        }
        assertEq(sumEq, 500 * MIN + 499);
        assertEq(sumLk, 500 * MIN + 499);
        assertEq(usdc.balanceOf(address(kismet)), 0);
    }

    // ================================================================ fuzz

    function _fuzzRun(uint128 total, uint16 slots, bool lucky, bytes32 seed) internal {
        Kismet.CreateParams memory p = _params(total, slots, lucky ? Kismet.Split.Lucky : Kismet.Split.Equal);
        if (lucky) p.seedHash = keccak256(abi.encodePacked(seed));
        uint256 id = _create(p);
        uint256 sum;
        for (uint256 i = 0; i < slots; ++i) {
            Kismet.Envelope memory e = _env(id);
            uint256 slotsLeft = slots - i;
            uint256 got = _paid(id, _recipient(i), seed);
            if (slotsLeft == 1) {
                assertEq(got, e.remainingAmount, "last spot takes the remainder");
            } else if (lucky) {
                assertEq(got, _luckyModel(e.remainingAmount, slotsLeft, i, seed));
            } else {
                assertEq(got, e.remainingAmount / slotsLeft);
            }
            assertGe(got, MIN, "every spot gets at least the minimum");
            sum += got;
        }
        assertEq(sum, total, "payouts sum exactly to the total");
        assertEq(_env(id).remainingAmount, 0);
        assertEq(usdc.balanceOf(address(kismet)), 0);
    }

    function testFuzz_Claim_PayoutsSumToTotal(uint128 total, uint16 slots, bool lucky, bytes32 seed) public {
        vm.assume(seed != bytes32(0));
        slots = uint16(bound(slots, 1, 30));
        total = uint128(bound(total, uint256(slots) * MIN, 1e13));
        _fuzzRun(total, slots, lucky, seed);
    }

    function testFuzz_Claim_PayoutsNearMinimum(uint16 slots, uint16 extra, bool lucky, bytes32 seed) public {
        vm.assume(seed != bytes32(0));
        slots = uint16(bound(slots, 1, 30));
        _fuzzRun(uint128(uint256(slots) * MIN + bound(extra, 0, 5_000)), slots, lucky, seed);
    }

    // ================================================================ reverts

    function test_Claim_WrongSignerRejected() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        (, uint256 otherKey) = makeAddrAndKey("other");
        bytes memory sig = _sign(otherKey, id, alice);
        vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidSignature.selector, id, signer));
        kismet.claim(id, alice, SEED, sig);
    }

    function test_Claim_SignatureBoundToRecipient() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        bytes memory sigForAlice = _sign(signerKey, id, alice);
        vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidSignature.selector, id, signer));
        kismet.claim(id, bob, SEED, sigForAlice);
        assertFalse(kismet.hasClaimed(id, bob));
    }

    function test_Claim_SignatureBoundToEnvelopeId() public {
        uint256 id1 = _createShared(30e6, 3, Kismet.Split.Equal);
        uint256 id2 = _createShared(30e6, 3, Kismet.Split.Equal);
        bytes memory sigFor2 = _sign(signerKey, id2, alice);
        vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidSignature.selector, id1, signer));
        kismet.claim(id1, alice, SEED, sigFor2);
        kismet.claim(id2, alice, SEED, sigFor2);
    }

    function test_Claim_SignatureBoundToContractAndChain() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        // a signature made for another Kismet deployment is useless here
        address[] memory tokens = new address[](1);
        tokens[0] = address(usdc);
        Kismet other = new Kismet(tokens);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerKey, other.claimDigest(id, alice));
        vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidSignature.selector, id, signer));
        kismet.claim(id, alice, SEED, abi.encodePacked(r, s, v));
        // and a signature made on another chain id is useless here
        bytes memory sig = _sign(signerKey, id, alice);
        vm.chainId(block.chainid + 1);
        vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidSignature.selector, id, signer));
        kismet.claim(id, alice, SEED, sig);
    }

    function test_Claim_MalformedAndMalleableSignaturesRejected() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        bytes memory expectedErr = abi.encodeWithSelector(Kismet.InvalidSignature.selector, id, signer);
        vm.expectRevert(expectedErr);
        kismet.claim(id, alice, SEED, "");
        vm.expectRevert(expectedErr);
        kismet.claim(id, alice, SEED, hex"1234567890");
        vm.expectRevert(expectedErr);
        kismet.claim(id, alice, SEED, new bytes(65)); // all zero: ecrecover fails
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerKey, _digest(id, alice));
        bytes32 highS = bytes32(SECP_N - uint256(s));
        uint8 flipped = v == 27 ? 28 : 27;
        vm.expectRevert(expectedErr);
        kismet.claim(id, alice, SEED, abi.encodePacked(r, highS, flipped));
        // the canonical signature still works
        kismet.claim(id, alice, SEED, abi.encodePacked(r, s, v));
    }

    function test_Claim_DoubleClaimRejected() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        _claim(id, alice);
        _tryClaimReverts(id, alice, Kismet.AlreadyClaimed.selector);
        assertEq(usdc.balanceOf(alice), 10e6);
    }

    function test_Claim_ZeroRecipientRejected() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        _tryClaimReverts(id, address(0), Kismet.InvalidRecipient.selector);
    }

    function test_Claim_NoSlotsLeft() public {
        uint256 id = _createShared(2e6, 1, Kismet.Split.Equal);
        _claim(id, alice);
        _tryClaimReverts(id, bob, Kismet.NoSlotsLeft.selector);
    }

    function test_Claim_UnknownEnvelope() public {
        bytes memory sig = _sign(signerKey, 99, alice);
        vm.expectRevert(Kismet.UnknownEnvelope.selector);
        kismet.claim(99, alice, SEED, sig);
        vm.expectRevert(Kismet.UnknownEnvelope.selector);
        kismet.claim(0, alice, SEED, sig);
    }

    function test_Claim_RejectedForLockedAndPerCodeEnvelopes() public {
        uint256 locked = _createLocked(1e6, alice);
        bytes memory sig = _sign(signerKey, locked, alice);
        vm.expectRevert(Kismet.InvalidKind.selector);
        kismet.claim(locked, alice, SEED, sig);
        CodeSet memory c = _createCodes(2);
        sig = _sign(c.keys[0], c.id, alice);
        vm.expectRevert(Kismet.InvalidKind.selector);
        kismet.claim(c.id, alice, SEED, sig);
    }

    function test_Claim_ExpiryBoundary() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        uint256 expiry = _env(id).expiry;
        vm.warp(expiry - 1);
        _claim(id, alice);
        vm.warp(expiry);
        _tryClaimReverts(id, bob, Kismet.Expired.selector);
        vm.warp(expiry + 1);
        _tryClaimReverts(id, bob, Kismet.Expired.selector);
    }

    // ================================================================ claimLocked

    function test_ClaimLocked_OnlyLockedToReceives_AnyoneTriggers() public {
        uint256 id = _createLocked(7e6, alice);
        vm.expectEmit(true, true, false, true, address(kismet));
        emit Kismet.EnvelopeClaimed(id, alice, 7e6);
        vm.prank(stranger);
        kismet.claimLocked(id);
        assertEq(usdc.balanceOf(alice), 7e6);
        assertEq(usdc.balanceOf(stranger), 0);
        assertEq(usdc.balanceOf(bob), 0);
        assertTrue(kismet.hasClaimed(id, alice));
        assertEq(_env(id).remainingAmount, 0);
        assertEq(_env(id).claimedCount, 1);
    }

    function test_ClaimLocked_CreatorAndRecipientCanAlsoTrigger() public {
        uint256 id1 = _createLocked(1e6, alice);
        vm.prank(creator);
        kismet.claimLocked(id1);
        uint256 id2 = _createLocked(1e6, bob);
        vm.prank(bob);
        kismet.claimLocked(id2);
        assertEq(usdc.balanceOf(alice), 1e6);
        assertEq(usdc.balanceOf(bob), 1e6);
    }

    function test_ClaimLocked_TwiceRejected() public {
        uint256 id = _createLocked(7e6, alice);
        kismet.claimLocked(id);
        vm.expectRevert(Kismet.AlreadyClaimed.selector);
        kismet.claimLocked(id);
        assertEq(usdc.balanceOf(alice), 7e6);
    }

    function test_ClaimLocked_AfterExpiryRejected() public {
        uint256 id = _createLocked(7e6, alice);
        vm.warp(_env(id).expiry - 1);
        uint256 snap = vm.snapshotState();
        kismet.claimLocked(id); // last second still fine
        vm.revertToState(snap);
        vm.warp(_env(id).expiry);
        vm.expectRevert(Kismet.Expired.selector);
        kismet.claimLocked(id);
        // creator then gets the money back
        kismet.refund(id);
        assertEq(usdc.balanceOf(alice), 0);
    }

    function test_ClaimLocked_RejectsOtherKindsAndUnknown() public {
        uint256 shared = _createShared(3e6, 1, Kismet.Split.Equal);
        vm.expectRevert(Kismet.InvalidKind.selector);
        kismet.claimLocked(shared);
        vm.expectRevert(Kismet.UnknownEnvelope.selector);
        kismet.claimLocked(42);
    }

    function test_ClaimLocked_NoRefundOrCancelAfterwards() public {
        uint256 id = _createLocked(7e6, alice);
        kismet.claimLocked(id);
        vm.prank(creator);
        vm.expectRevert(Kismet.ClaimsExist.selector);
        kismet.cancel(id);
        vm.warp(_env(id).expiry);
        vm.expectRevert(Kismet.NothingToRefund.selector);
        kismet.refund(id);
    }

    // ================================================================ Timed

    function test_Timed_FirstClaimSetsFirstClaimAtAndWindow() public {
        uint256 id = _createTimed(30e6, 3, 600, uint64(block.timestamp + 3 days));
        assertEq(_env(id).firstClaimAt, 0);
        assertEq(kismet.effectiveExpiry(id), _env(id).expiry, "no claim yet: absolute expiry");
        vm.warp(T0 + 1000);
        _claim(id, alice);
        assertEq(_env(id).firstClaimAt, T0 + 1000);
        assertEq(kismet.effectiveExpiry(id), T0 + 1600);
        vm.warp(T0 + 1300);
        _claim(id, bob);
        assertEq(_env(id).firstClaimAt, T0 + 1000, "later claims do not move the window");
        assertEq(kismet.effectiveExpiry(id), T0 + 1600);
    }

    function test_Timed_ClaimAfterWindowRejected_RefundAllowedExactlyThen() public {
        uint256 id = _createTimed(30e6, 3, 600, uint64(block.timestamp + 3 days));
        _claim(id, alice);
        vm.warp(T0 + 599);
        vm.expectRevert(Kismet.NotExpired.selector);
        kismet.refund(id);
        _claim(id, bob); // still inside the window
        vm.warp(T0 + 600);
        _tryClaimReverts(id, carol, Kismet.Expired.selector);
        uint256 before = usdc.balanceOf(creator);
        kismet.refund(id);
        assertEq(usdc.balanceOf(creator) - before, 10e6, "unclaimed third returns to the creator");
    }

    function test_Timed_AbsoluteExpiryStillCaps() public {
        uint256 id = _createTimed(30e6, 3, 600, uint64(block.timestamp + 300));
        vm.warp(T0 + 100);
        _claim(id, alice);
        assertEq(kismet.effectiveExpiry(id), T0 + 300, "window would end at +700 but absolute expiry is +300");
        vm.warp(T0 + 299);
        _claim(id, bob);
        vm.warp(T0 + 300);
        _tryClaimReverts(id, carol, Kismet.Expired.selector);
        kismet.refund(id);
    }

    function test_Timed_NoClaimUsesAbsoluteExpiry() public {
        uint256 id = _createTimed(30e6, 3, 600, uint64(block.timestamp + 3 days));
        vm.warp(T0 + 3 days - 1);
        vm.expectRevert(Kismet.NotExpired.selector);
        kismet.refund(id);
        vm.warp(T0 + 3 days);
        kismet.refund(id);
        assertEq(uint8(_env(id).state), uint8(Kismet.State.Refunded));
    }

    function test_NonTimed_DoesNotRecordFirstClaimAt() public {
        uint256 id = _createShared(30e6, 3, Kismet.Split.Equal);
        _claim(id, alice);
        assertEq(_env(id).firstClaimAt, 0);
        assertEq(kismet.effectiveExpiry(id), _env(id).expiry);
    }
}
