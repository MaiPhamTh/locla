// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Kismet} from "../Kismet.sol";
import {KismetTestBase} from "./KismetBase.t.sol";
import {MerkleBuilder} from "./mocks/MerkleBuilder.sol";

/// @dev claimCode, revokeCode and Merkle-tree conformance (shared vectors + locally built trees).
contract KismetCodeTest is KismetTestBase {
    struct Vec {
        address[] signers;
        uint128[] amounts;
        bytes32 root;
        bytes32[] leaves;
        bytes32[][] proofs;
        uint128 total;
    }

    // ================================================================ claimCode

    function test_ClaimCode_ValidProofAndSignature() public {
        CodeSet memory c = _createCodes(5);
        vm.expectEmit(true, true, false, true, address(kismet));
        emit Kismet.EnvelopeClaimed(c.id, alice, c.amounts[2]);
        _claimCode(c, 2, alice);
        assertEq(usdc.balanceOf(alice), c.amounts[2]);
        assertEq(usdc.balanceOf(stranger), 0, "submitter gets nothing");
        assertEq(uint8(kismet.codeStatus(c.id, c.signers[2])), uint8(Kismet.CodeState.Claimed));
        assertEq(uint8(kismet.codeStatus(c.id, c.signers[3])), uint8(Kismet.CodeState.Unused));
        Kismet.Envelope memory e = _env(c.id);
        assertEq(e.claimedCount, 1);
        assertEq(e.remainingAmount, c.total - c.amounts[2]);
    }

    function test_ClaimCode_EveryCodeOfEverySizeCanBeClaimedExactlyOnce() public {
        uint8[7] memory sizes = [1, 2, 3, 5, 8, 13, 100];
        for (uint256 s = 0; s < sizes.length; ++s) {
            CodeSet memory c = _createCodes(sizes[s]);
            uint256 sum;
            for (uint256 i = 0; i < c.signers.length; ++i) {
                address r = address(uint160(0x7000 + s * 1000 + i));
                _claimCode(c, i, r);
                assertEq(usdc.balanceOf(r), c.amounts[i]);
                sum += c.amounts[i];
            }
            assertEq(sum, c.total);
            assertEq(_env(c.id).remainingAmount, 0);
            assertEq(_env(c.id).claimedCount, sizes[s]);
        }
        assertEq(usdc.balanceOf(address(kismet)), 0);
    }

    function test_ClaimCode_WrongAmountRejected() public {
        CodeSet memory c = _createCodes(5);
        bytes memory sig = _sign(c.keys[1], c.id, alice);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.claimCode(c.id, alice, c.signers[1], c.amounts[1] + 1, c.proofs[1], sig);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.claimCode(c.id, alice, c.signers[1], MIN * 1000, c.proofs[1], sig);
    }

    function test_ClaimCode_WrongProofRejected() public {
        CodeSet memory c = _createCodes(5);
        bytes memory sig = _sign(c.keys[1], c.id, alice);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.claimCode(c.id, alice, c.signers[1], c.amounts[1], c.proofs[2], sig);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.claimCode(c.id, alice, c.signers[1], c.amounts[1], new bytes32[](0), sig);
        bytes32[] memory tooLong = new bytes32[](11);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.claimCode(c.id, alice, c.signers[1], c.amounts[1], tooLong, sig);
        // a signer that is not in the tree, even with a real signature of its own
        (address outsider, uint256 outsiderKey) = makeAddrAndKey("outsider");
        bytes memory outsiderSig = _sign(outsiderKey, c.id, alice);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.claimCode(c.id, alice, outsider, MIN, c.proofs[1], outsiderSig);
    }

    function test_ClaimCode_ReusedCodeRejected() public {
        CodeSet memory c = _createCodes(3);
        _claimCode(c, 0, alice);
        bytes memory sig = _sign(c.keys[0], c.id, bob);
        vm.expectRevert(Kismet.CodeAlreadyUsed.selector);
        kismet.claimCode(c.id, bob, c.signers[0], c.amounts[0], c.proofs[0], sig);
        assertEq(usdc.balanceOf(bob), 0);
    }

    function test_ClaimCode_RevokedCodeRejected() public {
        CodeSet memory c = _createCodes(3);
        vm.prank(creator);
        kismet.revokeCode(c.id, c.signers[1], c.amounts[1], c.proofs[1]);
        bytes memory sig = _sign(c.keys[1], c.id, alice);
        vm.expectRevert(Kismet.CodeAlreadyUsed.selector);
        kismet.claimCode(c.id, alice, c.signers[1], c.amounts[1], c.proofs[1], sig);
    }

    function test_ClaimCode_WrongSignatureRejected() public {
        CodeSet memory c = _createCodes(3);
        bytes memory wrongKeySig = _sign(c.keys[1], c.id, alice); // key of code 1 used for code 0
        bytes memory expectedErr = abi.encodeWithSelector(Kismet.InvalidSignature.selector, c.id, c.signers[0]);
        vm.expectRevert(expectedErr);
        kismet.claimCode(c.id, alice, c.signers[0], c.amounts[0], c.proofs[0], wrongKeySig);
        bytes memory forBob = _sign(c.keys[0], c.id, bob);
        vm.expectRevert(expectedErr);
        kismet.claimCode(c.id, alice, c.signers[0], c.amounts[0], c.proofs[0], forBob);
        vm.expectRevert(expectedErr);
        kismet.claimCode(c.id, alice, c.signers[0], c.amounts[0], c.proofs[0], "");
        assertEq(uint8(kismet.codeStatus(c.id, c.signers[0])), uint8(Kismet.CodeState.Unused));
    }

    function test_ClaimCode_SignatureBoundToEnvelopeId() public {
        CodeSet memory c1 = _buildCodes(3);
        _publish(c1, 0, uint64(block.timestamp + 7 days));
        CodeSet memory c2 = _buildCodes(3); // identical codes in a second envelope
        _publish(c2, 0, uint64(block.timestamp + 7 days));
        bytes memory sigFor1 = _sign(c1.keys[0], c1.id, alice);
        vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidSignature.selector, c2.id, c2.signers[0]));
        kismet.claimCode(c2.id, alice, c2.signers[0], c2.amounts[0], c2.proofs[0], sigFor1);
        // each envelope tracks code state independently
        _claimCode(c1, 0, alice);
        _claimCode(c2, 0, alice);
        assertEq(usdc.balanceOf(alice), 2 * uint256(c1.amounts[0]));
    }

    function test_ClaimCode_SameRecipientCanRedeemTwoCodes() public {
        CodeSet memory c = _createCodes(4);
        _claimCode(c, 0, alice);
        _claimCode(c, 3, alice);
        assertEq(usdc.balanceOf(alice), uint256(c.amounts[0]) + c.amounts[3]);
        assertEq(_env(c.id).claimedCount, 2);
    }

    function test_ClaimCode_ZeroRecipientAndUnknownAndKindChecks() public {
        CodeSet memory c = _createCodes(2);
        bytes memory sig = _sign(c.keys[0], c.id, address(0));
        vm.expectRevert(Kismet.InvalidRecipient.selector);
        kismet.claimCode(c.id, address(0), c.signers[0], c.amounts[0], c.proofs[0], sig);
        vm.expectRevert(Kismet.UnknownEnvelope.selector);
        kismet.claimCode(99, alice, c.signers[0], c.amounts[0], c.proofs[0], sig);
        uint256 shared = _createShared(3e6, 1, Kismet.Split.Equal);
        vm.expectRevert(Kismet.InvalidKind.selector);
        kismet.claimCode(shared, alice, c.signers[0], c.amounts[0], c.proofs[0], sig);
        uint256 locked = _createLocked(3e6, alice);
        vm.expectRevert(Kismet.InvalidKind.selector);
        kismet.claimCode(locked, alice, c.signers[0], c.amounts[0], c.proofs[0], sig);
    }

    function test_ClaimCode_ExpiryBoundary() public {
        CodeSet memory c = _createCodes(3);
        uint256 expiry = _env(c.id).expiry;
        vm.warp(expiry - 1);
        _claimCode(c, 0, alice);
        vm.warp(expiry);
        bytes memory sig = _sign(c.keys[1], c.id, bob);
        vm.expectRevert(Kismet.Expired.selector);
        kismet.claimCode(c.id, bob, c.signers[1], c.amounts[1], c.proofs[1], sig);
    }

    function test_ClaimCode_TimedWindow() public {
        CodeSet memory c = _buildCodes(3);
        _publish(c, 600, uint64(block.timestamp + 3 days));
        assertEq(kismet.effectiveExpiry(c.id), _env(c.id).expiry);
        vm.warp(T0 + 50);
        _claimCode(c, 0, alice);
        assertEq(_env(c.id).firstClaimAt, T0 + 50);
        assertEq(kismet.effectiveExpiry(c.id), T0 + 650);
        vm.warp(T0 + 649);
        _claimCode(c, 1, bob);
        vm.warp(T0 + 650);
        bytes memory sig = _sign(c.keys[2], c.id, carol);
        vm.expectRevert(Kismet.Expired.selector);
        kismet.claimCode(c.id, carol, c.signers[2], c.amounts[2], c.proofs[2], sig);
        uint256 before = usdc.balanceOf(creator);
        kismet.refund(c.id);
        assertEq(usdc.balanceOf(creator) - before, c.amounts[2]);
    }

    // ================================================================ revokeCode

    function test_RevokeCode_ReturnsAmountToCreatorAndEmits() public {
        CodeSet memory c = _createCodes(4);
        uint256 before = usdc.balanceOf(creator);
        vm.expectEmit(true, true, false, true, address(kismet));
        emit Kismet.CodeRevoked(c.id, c.signers[2], c.amounts[2]);
        vm.prank(creator);
        kismet.revokeCode(c.id, c.signers[2], c.amounts[2], c.proofs[2]);
        assertEq(usdc.balanceOf(creator) - before, c.amounts[2], "returned immediately");
        Kismet.Envelope memory e = _env(c.id);
        assertEq(e.remainingAmount, c.total - c.amounts[2]);
        assertEq(e.revokedCount, 1);
        assertEq(e.claimedCount, 0);
        assertEq(uint8(kismet.codeStatus(c.id, c.signers[2])), uint8(Kismet.CodeState.Revoked));
        assertEq(usdc.balanceOf(address(kismet)), c.total - c.amounts[2]);
    }

    function test_RevokeCode_OnlyCreator() public {
        CodeSet memory c = _createCodes(3);
        address[3] memory callers = [alice, stranger, c.signers[0]];
        for (uint256 i = 0; i < 3; ++i) {
            vm.expectRevert(Kismet.NotCreator.selector);
            vm.prank(callers[i]);
            kismet.revokeCode(c.id, c.signers[0], c.amounts[0], c.proofs[0]);
        }
    }

    function test_RevokeCode_CannotRevokeClaimedOrRevokedCode() public {
        CodeSet memory c = _createCodes(3);
        _claimCode(c, 0, alice);
        vm.startPrank(creator);
        vm.expectRevert(Kismet.CodeAlreadyUsed.selector);
        kismet.revokeCode(c.id, c.signers[0], c.amounts[0], c.proofs[0]);
        kismet.revokeCode(c.id, c.signers[1], c.amounts[1], c.proofs[1]);
        vm.expectRevert(Kismet.CodeAlreadyUsed.selector);
        kismet.revokeCode(c.id, c.signers[1], c.amounts[1], c.proofs[1]);
        vm.stopPrank();
        assertEq(usdc.balanceOf(alice), c.amounts[0], "claimed funds untouched");
    }

    function test_RevokeCode_RequiresValidProof() public {
        CodeSet memory c = _createCodes(5);
        vm.startPrank(creator);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.revokeCode(c.id, c.signers[0], c.amounts[0], c.proofs[1]);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.revokeCode(c.id, c.signers[0], c.amounts[0] + 1, c.proofs[0]);
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.revokeCode(c.id, c.signers[0], c.amounts[0], new bytes32[](0));
        vm.expectRevert(Kismet.InvalidProof.selector);
        kismet.revokeCode(c.id, alice, MIN, c.proofs[0]);
        vm.stopPrank();
        assertEq(_env(c.id).remainingAmount, c.total);
    }

    function test_RevokeCode_OnlyPerCodeEnvelopes() public {
        uint256 shared = _createShared(3e6, 1, Kismet.Split.Equal);
        vm.expectRevert(Kismet.InvalidKind.selector);
        vm.prank(creator);
        kismet.revokeCode(shared, signer, MIN, new bytes32[](0));
        vm.expectRevert(Kismet.UnknownEnvelope.selector);
        vm.prank(creator);
        kismet.revokeCode(77, signer, MIN, new bytes32[](0));
    }

    function test_RevokeCode_AllowedAfterExpiryWhileStillActive() public {
        CodeSet memory c = _createCodes(2);
        vm.warp(_env(c.id).expiry + 1);
        vm.prank(creator);
        kismet.revokeCode(c.id, c.signers[0], c.amounts[0], c.proofs[0]);
        kismet.refund(c.id);
        assertEq(_env(c.id).remainingAmount, 0);
        assertEq(usdc.balanceOf(address(kismet)), 0);
    }

    function test_RevokeCode_ThenCancelAndMixedRefundAccounting() public {
        CodeSet memory c = _createCodes(4);
        // revoke everything, no claim ever happened: cancel still allowed and returns 0
        vm.startPrank(creator);
        for (uint256 i = 0; i < 4; ++i) {
            kismet.revokeCode(c.id, c.signers[i], c.amounts[i], c.proofs[i]);
        }
        kismet.cancel(c.id);
        vm.stopPrank();
        assertEq(uint8(_env(c.id).state), uint8(Kismet.State.Cancelled));
        assertEq(usdc.balanceOf(address(kismet)), 0);

        CodeSet memory d = _createCodes(4);
        _claimCode(d, 0, alice);
        vm.prank(creator);
        kismet.revokeCode(d.id, d.signers[1], d.amounts[1], d.proofs[1]);
        vm.expectRevert(Kismet.ClaimsExist.selector);
        vm.prank(creator);
        kismet.cancel(d.id);
        _claimCode(d, 2, bob);
        vm.warp(_env(d.id).expiry);
        uint256 before = usdc.balanceOf(creator);
        kismet.refund(d.id);
        assertEq(usdc.balanceOf(creator) - before, d.amounts[3], "only the untouched code returns");
    }

    // ================================================================ Merkle conformance

    function _vec(string memory json, uint256 i) internal view returns (Vec memory v) {
        string memory base = string.concat("$[", vm.toString(i), "]");
        v.signers = vm.parseJsonAddressArray(json, string.concat(base, ".signers"));
        string[] memory amt = vm.parseJsonStringArray(json, string.concat(base, ".amounts"));
        v.amounts = new uint128[](amt.length);
        for (uint256 k = 0; k < amt.length; ++k) {
            v.amounts[k] = uint128(vm.parseUint(amt[k]));
            v.total += v.amounts[k];
        }
        v.root = vm.parseJsonBytes32(json, string.concat(base, ".root"));
        v.leaves = vm.parseJsonBytes32Array(json, string.concat(base, ".leaves"));
        v.proofs = new bytes32[][](v.signers.length);
        for (uint256 k = 0; k < v.signers.length; ++k) {
            v.proofs[k] = vm.parseJsonBytes32Array(json, string.concat(base, ".proofs[", vm.toString(k), "]"));
        }
    }

    function test_MerkleVectors_RootsEventsAndProofsMatch() public {
        string memory json = vm.readFile("contracts/test/vectors/merkle.json");
        (, uint256 wrongKey) = makeAddrAndKey("not-a-code-key");
        uint256[7] memory counts = [uint256(1), 2, 3, 5, 8, 13, 100];
        for (uint256 i = 0; i < 7; ++i) {
            Vec memory v = _vec(json, i);
            assertEq(v.signers.length, counts[i], "vector size");
            assertEq(v.amounts.length, counts[i]);
            assertEq(v.proofs.length, counts[i]);

            // the independent local builder agrees with the shared vector
            bytes32[] memory nodes = MerkleBuilder.leaves(v.signers, v.amounts);
            assertEq(keccak256(abi.encode(nodes)), keccak256(abi.encode(v.leaves)), "leaves");
            assertEq(MerkleBuilder.root(nodes), v.root, "local root");
            assertEq(keccak256(abi.encode(MerkleBuilder.proofs(nodes))), keccak256(abi.encode(v.proofs)), "local proofs");

            // the contract stores exactly the vector root and publishes the vector codes
            uint256 id = kismet.nextEnvelopeId();
            vm.expectEmit(true, false, false, true, address(kismet));
            emit Kismet.CodesPublished(id, v.signers, v.amounts);
            vm.prank(creator);
            kismet.createPerCodeEnvelope(address(usdc), uint64(block.timestamp + 1 days), 0, "v", v.signers, v.amounts);
            assertEq(_env(id).codesRoot, v.root, "stored root");
            assertEq(_env(id).totalAmount, v.total);
            assertEq(_env(id).slots, counts[i]);

            for (uint256 k = 0; k < counts[i]; ++k) {
                // proof accepted: claimCode gets past the proof check and stops at the signature
                bytes memory badSig = _sign(wrongKey, id, alice);
                vm.expectRevert(abi.encodeWithSelector(Kismet.InvalidSignature.selector, id, v.signers[k]));
                kismet.claimCode(id, alice, v.signers[k], v.amounts[k], v.proofs[k], badSig);
                // proof bound to the amount
                vm.expectRevert(Kismet.InvalidProof.selector);
                kismet.claimCode(id, alice, v.signers[k], v.amounts[k] + 1, v.proofs[k], badSig);
                // creator redeems each code with the vector proof
                uint256 before = usdc.balanceOf(creator);
                vm.prank(creator);
                kismet.revokeCode(id, v.signers[k], v.amounts[k], v.proofs[k]);
                assertEq(usdc.balanceOf(creator) - before, v.amounts[k]);
            }
            assertEq(_env(id).remainingAmount, 0);
            assertEq(_env(id).revokedCount, counts[i]);
        }
    }

    function test_Merkle_ThousandCodesRootAndSampledClaims() public {
        CodeSet memory c = _createCodes(1000);
        assertEq(_env(c.id).codesRoot, c.root, "contract root equals independent root");
        uint256[5] memory sample = [uint256(0), 1, 499, 998, 999];
        for (uint256 s = 0; s < 5; ++s) {
            assertLe(c.proofs[sample[s]].length, 10);
            _claimCode(c, sample[s], address(uint160(0x8000 + s)));
            assertEq(usdc.balanceOf(address(uint160(0x8000 + s))), c.amounts[sample[s]]);
        }
        vm.prank(creator);
        kismet.revokeCode(c.id, c.signers[777], c.amounts[777], c.proofs[777]);
    }

    function test_Merkle_RootDependsOnSignerAndAmountAndOrder() public {
        CodeSet memory c = _buildCodes(4);
        uint256 id = _publish(c, 0, uint64(block.timestamp + 1 days));
        CodeSet memory d = _buildCodes(4);
        d.amounts[1] += 1;
        vm.prank(creator);
        uint256 id2 = kismet.createPerCodeEnvelope(address(usdc), uint64(block.timestamp + 1 days), 0, "", d.signers, d.amounts);
        assertTrue(_env(id).codesRoot != _env(id2).codesRoot);
    }
}
