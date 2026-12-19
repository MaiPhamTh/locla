// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Vm} from "forge-std/Vm.sol";
import {Kismet} from "../Kismet.sol";
import {KismetTestBase} from "./KismetBase.t.sol";

/// @dev Event order (lifecycle event first, token transfer after) and exact error data.
contract KismetEventsTest is KismetTestBase {
    bytes32 internal constant TRANSFER = keccak256("Transfer(address,address,uint256)");

    /// Index of the first log with `topic0` emitted by `emitter`, or max uint if none.
    function _indexOf(Vm.Log[] memory logs, address emitter, bytes32 topic0) internal pure returns (uint256) {
        for (uint256 i = 0; i < logs.length; ++i) {
            if (logs[i].emitter == emitter && logs[i].topics[0] == topic0) return i;
        }
        return type(uint256).max;
    }

    function _lastIndexOf(Vm.Log[] memory logs, address emitter, bytes32 topic0) internal pure returns (uint256 found) {
        found = type(uint256).max;
        for (uint256 i = 0; i < logs.length; ++i) {
            if (logs[i].emitter == emitter && logs[i].topics[0] == topic0) found = i;
        }
    }

    function test_Claim_EmitsEnvelopeEventBeforeTokenTransfer() public {
        uint256 id = _createShared(1_000_000, 2, Kismet.Split.Equal);
        bytes memory sig = _sign(signerKey, id, alice);
        vm.recordLogs();
        vm.prank(stranger);
        kismet.claim(id, alice, SEED, sig);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        uint256 claimEvent = _indexOf(logs, address(kismet), Kismet.EnvelopeClaimed.selector);
        uint256 transfer = _indexOf(logs, address(usdc), TRANSFER);
        assertLt(claimEvent, type(uint256).max, "claim event missing");
        assertLt(transfer, type(uint256).max, "token transfer missing");
        assertLt(claimEvent, transfer, "the envelope event must come before the token transfer");
    }

    function test_Create_EmitsEnvelopeEventBeforeTokenPull() public {
        vm.recordLogs();
        _createShared(1_000_000, 2, Kismet.Split.Equal);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 created = _indexOf(logs, address(kismet), Kismet.EnvelopeCreated.selector);
        uint256 transfer = _indexOf(logs, address(usdc), TRANSFER);
        assertLt(created, transfer, "EnvelopeCreated must come before the token transfer");
    }

    function test_Cancel_And_Refund_EmitBeforeTokenTransfer() public {
        uint256 a = _createShared(1_000_000, 2, Kismet.Split.Equal);
        vm.recordLogs();
        vm.prank(creator);
        kismet.cancel(a);
        Vm.Log[] memory cancelLogs = vm.getRecordedLogs();
        assertLt(
            _indexOf(cancelLogs, address(kismet), Kismet.EnvelopeCancelled.selector),
            _lastIndexOf(cancelLogs, address(usdc), TRANSFER),
            "cancel event after transfer"
        );

        uint256 b = _createShared(1_000_000, 2, Kismet.Split.Equal);
        vm.warp(block.timestamp + 8 days);
        vm.recordLogs();
        vm.prank(stranger);
        kismet.refund(b);
        Vm.Log[] memory refundLogs = vm.getRecordedLogs();
        assertLt(
            _indexOf(refundLogs, address(kismet), Kismet.EnvelopeRefunded.selector),
            _lastIndexOf(refundLogs, address(usdc), TRANSFER),
            "refund event after transfer"
        );
    }

    function test_InsufficientAmount_CarriesSuppliedAndRequired() public {
        Kismet.CreateParams memory p = _params(MIN * 3 - 1, 3, Kismet.Split.Equal);
        vm.expectRevert(abi.encodeWithSelector(Kismet.InsufficientAmount.selector, uint256(MIN * 3 - 1), uint256(MIN * 3)));
        vm.prank(creator);
        kismet.createEnvelope(p);
    }

    function test_InvalidExpiry_CarriesTheRejectedValue() public {
        Kismet.CreateParams memory p = _params(1_000_000, 2, Kismet.Split.Equal);
        p.expiry = uint64(block.timestamp);
        vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidExpiry.selector, p.expiry));
        vm.prank(creator);
        kismet.createEnvelope(p);
    }

    function test_InvalidSignature_CarriesEnvelopeAndExpectedSigner() public {
        uint256 id = _createShared(1_000_000, 2, Kismet.Split.Equal);
        (, uint256 otherKey) = makeAddrAndKey("someone else");
        bytes memory bad = _sign(otherKey, id, alice);
        vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidSignature.selector, id, signer));
        vm.prank(stranger);
        kismet.claim(id, alice, SEED, bad);
    }
}
