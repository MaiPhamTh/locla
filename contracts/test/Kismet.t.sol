// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {console2} from "forge-std/Test.sol";
import {stdError} from "forge-std/StdError.sol";
import {Kismet} from "../Kismet.sol";
import {KismetTestBase} from "./KismetBase.t.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {FeeOnTransferToken} from "./mocks/FeeOnTransferToken.sol";

/// @dev Constructor, createEnvelope and createPerCodeEnvelope.
contract KismetTest is KismetTestBase {
    // ================================================================ constructor

    function _one(address t) internal pure returns (address[] memory a) {
        a = new address[](1);
        a[0] = t;
    }

    function test_Constructor_StoresTokensAndMinimums() public view {
        address[] memory list = kismet.allowedTokens();
        assertEq(list.length, 2);
        assertEq(list[0], address(usdc));
        assertEq(list[1], address(eurc));
        (bool allowed, uint8 dec, uint128 min) = kismet.tokenInfo(address(usdc));
        assertTrue(allowed);
        assertEq(dec, 6);
        assertEq(min, 10_000);
        assertEq(kismet.nextEnvelopeId(), 1);
        (bool other,,) = kismet.tokenInfo(address(0xBEEF));
        assertFalse(other);
    }

    function test_Constructor_EmitsTokenAllowedPerToken() public {
        address[] memory tokens = new address[](2);
        tokens[0] = address(usdc);
        tokens[1] = address(eurc);
        vm.expectEmit(true, false, false, true);
        emit Kismet.TokenAllowed(address(usdc), 6, 10_000);
        vm.expectEmit(true, false, false, true);
        emit Kismet.TokenAllowed(address(eurc), 6, 10_000);
        new Kismet(tokens);
    }

    function test_Constructor_Eip712DomainIsKismetV2() public view {
        (, string memory name, string memory version, uint256 chainId, address vc,,) = kismet.eip712Domain();
        assertEq(name, "Kismet");
        assertEq(version, "2");
        assertEq(chainId, block.chainid);
        assertEq(vc, address(kismet));
        assertEq(kismet.claimDigest(5, alice), _digest(5, alice));
    }

    function test_Constructor_RevertsOnEmptyList() public {
        vm.expectRevert(Kismet.InvalidTokenCount.selector);
        new Kismet(new address[](0));
    }

    function test_Constructor_NineTokensRejectedEightAccepted() public {
        address[] memory tokens = new address[](9);
        for (uint256 i = 0; i < 9; ++i) {
            tokens[i] = address(new MockERC20("T", "T", 6));
        }
        vm.expectRevert(Kismet.InvalidTokenCount.selector);
        new Kismet(tokens);
        address[] memory eight = new address[](8);
        for (uint256 i = 0; i < 8; ++i) {
            eight[i] = tokens[i];
        }
        Kismet k = new Kismet(eight);
        assertEq(k.allowedTokens().length, 8);
    }

    function test_Constructor_RevertsOnZeroAddress() public {
        address[] memory tokens = new address[](2);
        tokens[0] = address(usdc);
        vm.expectRevert(Kismet.InvalidToken.selector);
        new Kismet(tokens);
    }

    function test_Constructor_RevertsOnDuplicates() public {
        address[] memory tokens = new address[](2);
        tokens[0] = address(usdc);
        tokens[1] = address(usdc);
        vm.expectRevert(Kismet.DuplicateToken.selector);
        new Kismet(tokens);
        address[] memory three = new address[](3);
        three[0] = address(usdc);
        three[1] = address(eurc);
        three[2] = address(usdc);
        vm.expectRevert(Kismet.DuplicateToken.selector);
        new Kismet(three);
    }

    function test_Constructor_DecimalsBounds() public {
        address[3] memory bad = [
            address(new MockERC20("T", "T", 0)),
            address(new MockERC20("T", "T", 1)),
            address(new MockERC20("T", "T", 19))
        ];
        for (uint256 i = 0; i < 3; ++i) {
            address[] memory list = _one(bad[i]);
            vm.expectRevert(Kismet.InvalidDecimals.selector);
            new Kismet(list);
        }

        Kismet low = new Kismet(_one(address(new MockERC20("T", "T", 2))));
        (, uint8 d2, uint128 m2) = low.tokenInfo(low.allowedTokens()[0]);
        assertEq(d2, 2);
        assertEq(m2, 1);
        Kismet high = new Kismet(_one(address(new MockERC20("T", "T", 18))));
        (, uint8 d18, uint128 m18) = high.tokenInfo(high.allowedTokens()[0]);
        assertEq(d18, 18);
        assertEq(m18, 1e16);
    }

    function test_Constructor_RevertsOnNonTokenAddress() public {
        vm.expectRevert();
        new Kismet(_one(makeAddr("eoa")));
    }

    // ================================================================ createEnvelope: happy paths

    function test_CreateShared_StoresEnvelopeAndPullsFunds() public {
        Kismet.CreateParams memory p = _params(90e6, 3, Kismet.Split.Lucky);
        uint256 before = usdc.balanceOf(creator);
        vm.expectEmit(true, true, true, true, address(kismet));
        emit Kismet.EnvelopeCreated(
            1, creator, address(usdc), Kismet.Kind.Shared, Kismet.Split.Lucky, 90e6, 3, p.expiry, 0, signer, address(0), "good luck"
        );
        uint256 id = _create(p);
        assertEq(id, 1);
        assertEq(kismet.nextEnvelopeId(), 2);
        assertEq(before - usdc.balanceOf(creator), 90e6);
        assertEq(usdc.balanceOf(address(kismet)), 90e6);
        Kismet.Envelope memory e = _env(id);
        assertEq(e.creator, creator);
        assertEq(e.token, address(usdc));
        assertEq(e.totalAmount, 90e6);
        assertEq(e.remainingAmount, 90e6);
        assertEq(e.slots, 3);
        assertEq(e.claimedCount, 0);
        assertEq(uint8(e.state), uint8(Kismet.State.Active));
        assertEq(e.seedHash, p.seedHash);
        assertEq(e.claimSigner, signer);
        assertEq(e.blessing, "good luck");
        assertEq(kismet.envelopesOf(creator).length, 1);
        assertEq(kismet.envelopesOf(creator)[0], 1);
        assertEq(kismet.effectiveExpiry(id), p.expiry);
    }

    function test_CreateLocked_StoresEnvelope() public {
        Kismet.CreateParams memory p = _lockedParams(5e6, alice);
        vm.expectEmit(true, true, true, true, address(kismet));
        emit Kismet.EnvelopeCreated(
            1, creator, address(usdc), Kismet.Kind.Locked, Kismet.Split.Equal, 5e6, 1, p.expiry, 0, address(0), alice, "good luck"
        );
        uint256 id = _create(p);
        Kismet.Envelope memory e = _env(id);
        assertEq(e.lockedTo, alice);
        assertEq(uint8(e.kind), uint8(Kismet.Kind.Locked));
        assertEq(e.remainingAmount, 5e6);
    }

    function test_CreateEnvelope_WorksForSecondToken() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.token = address(eurc);
        uint256 id = _create(p);
        assertEq(eurc.balanceOf(address(kismet)), 1e6);
        assertEq(_env(id).token, address(eurc));
    }

    function test_CreateEnvelope_BoundaryValuesAccepted() public {
        Kismet.CreateParams memory p = _params(500 * MIN, 500, Kismet.Split.Equal);
        p.expiry = uint64(block.timestamp + 365 days);
        p.window = 60;
        p.blessing = string(new bytes(120));
        _create(p);
        p.window = 86400;
        p.totalAmount = MIN;
        p.slots = 1;
        _create(p);
    }

    // ================================================================ createEnvelope: reverts

    function _expectCreateRevert(Kismet.CreateParams memory p, bytes4 sel) internal {
        vm.expectPartialRevert(sel);
        vm.prank(creator);
        kismet.createEnvelope(p);
    }

    function test_CreateEnvelope_RevertsOnTokenNotAllowed() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.token = address(new MockERC20("X", "X", 6));
        _expectCreateRevert(p, Kismet.TokenNotAllowed.selector);
        p.token = address(0);
        _expectCreateRevert(p, Kismet.TokenNotAllowed.selector);
    }

    function test_CreateEnvelope_RevertsOnBadExpiry() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.expiry = uint64(block.timestamp);
        _expectCreateRevert(p, Kismet.InvalidExpiry.selector);
        p.expiry = uint64(block.timestamp - 1);
        _expectCreateRevert(p, Kismet.InvalidExpiry.selector);
        p.expiry = uint64(block.timestamp + 365 days + 1);
        _expectCreateRevert(p, Kismet.InvalidExpiry.selector);
        p.expiry = type(uint64).max;
        _expectCreateRevert(p, Kismet.InvalidExpiry.selector);
    }

    function test_CreateEnvelope_RevertsOnBadWindow() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.window = 1;
        _expectCreateRevert(p, Kismet.InvalidWindow.selector);
        p.window = 59;
        _expectCreateRevert(p, Kismet.InvalidWindow.selector);
        p.window = 86401;
        _expectCreateRevert(p, Kismet.InvalidWindow.selector);
    }

    function test_CreateEnvelope_RevertsOnLongBlessing() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.blessing = string(new bytes(121));
        _expectCreateRevert(p, Kismet.BlessingTooLong.selector);
    }

    function test_CreateShared_RevertsOnInvalidSlots() public {
        Kismet.CreateParams memory p = _params(1e9, 0, Kismet.Split.Equal);
        _expectCreateRevert(p, Kismet.InvalidSlots.selector);
        p.slots = 501;
        _expectCreateRevert(p, Kismet.InvalidSlots.selector);
    }

    function test_CreateShared_RevertsOnZeroSigner() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.claimSigner = address(0);
        _expectCreateRevert(p, Kismet.InvalidSigner.selector);
    }

    function test_CreateShared_RevertsOnLockedToSet() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.lockedTo = alice;
        _expectCreateRevert(p, Kismet.InvalidLockedRecipient.selector);
    }

    function test_CreateShared_LuckyRequiresSeedHash() public {
        Kismet.CreateParams memory p = _params(1e6, 2, Kismet.Split.Lucky);
        p.seedHash = bytes32(0);
        _expectCreateRevert(p, Kismet.InvalidSeed.selector);
    }

    function test_CreateEnvelope_RevertsOnInsufficientAmount() public {
        Kismet.CreateParams memory p = _params(3 * MIN - 1, 3, Kismet.Split.Equal);
        _expectCreateRevert(p, Kismet.InsufficientAmount.selector);
        p.totalAmount = 3 * MIN; // exact boundary is accepted
        _create(p);
        p.totalAmount = 0;
        _expectCreateRevert(p, Kismet.InsufficientAmount.selector);
        Kismet.CreateParams memory l = _lockedParams(MIN - 1, alice);
        _expectCreateRevert(l, Kismet.InsufficientAmount.selector);
    }

    function test_CreateLocked_RevertsOnInvalidParameters() public {
        Kismet.CreateParams memory p = _lockedParams(1e6, alice);
        p.slots = 2;
        _expectCreateRevert(p, Kismet.InvalidSlots.selector);
        p.slots = 0;
        _expectCreateRevert(p, Kismet.InvalidSlots.selector);
        p = _lockedParams(1e6, address(0));
        _expectCreateRevert(p, Kismet.InvalidLockedRecipient.selector);
        p = _lockedParams(1e6, alice);
        p.claimSigner = signer;
        _expectCreateRevert(p, Kismet.InvalidSigner.selector);
        p = _lockedParams(1e6, alice);
        p.split = Kismet.Split.Lucky;
        _expectCreateRevert(p, Kismet.InvalidSplit.selector);
        p = _lockedParams(1e6, alice);
        p.window = 60;
        _expectCreateRevert(p, Kismet.InvalidWindow.selector);
    }

    function test_CreateEnvelope_RejectsPerCodeKind() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.kind = Kismet.Kind.PerCode;
        _expectCreateRevert(p, Kismet.InvalidKind.selector);
    }

    function test_CreateEnvelope_RevertsWithoutAllowanceOrBalance() public {
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        vm.expectRevert();
        vm.prank(stranger); // no tokens, no allowance
        kismet.createEnvelope(p);
        assertEq(kismet.nextEnvelopeId(), 1);
    }

    function test_CreateEnvelope_RejectsFeeOnTransferToken() public {
        FeeOnTransferToken fee = new FeeOnTransferToken(100); // 1%
        Kismet k = new Kismet(_one(address(fee)));
        fee.mint(creator, 1e9);
        vm.prank(creator);
        fee.approve(address(k), type(uint256).max);
        Kismet.CreateParams memory p = _params(1e6, 1, Kismet.Split.Equal);
        p.token = address(fee);
        vm.expectRevert(abi.encodeWithSelector(Kismet.DepositMismatch.selector, address(fee), 1e6, 990_000));
        vm.prank(creator);
        k.createEnvelope(p);
        // per-code envelopes are protected too
        address[] memory s = new address[](1);
        s[0] = signer;
        uint128[] memory a = new uint128[](1);
        a[0] = 1e6;
        vm.expectRevert(abi.encodeWithSelector(Kismet.DepositMismatch.selector, address(fee), 1e6, 990_000));
        vm.prank(creator);
        k.createPerCodeEnvelope(address(fee), uint64(block.timestamp + 1 days), 0, "", s, a);
        // with the fee off the same call works
        fee.setFeeBps(0);
        vm.prank(creator);
        k.createEnvelope(p);
    }

    // ================================================================ createPerCodeEnvelope

    function _perCode(address[] memory s, uint128[] memory a) internal returns (uint256) {
        vm.prank(creator);
        return kismet.createPerCodeEnvelope(address(usdc), uint64(block.timestamp + 7 days), 0, "x", s, a);
    }

    function _expectPerCodeRevert(address[] memory s, uint128[] memory a, bytes4 sel) internal {
        vm.expectPartialRevert(sel);
        vm.prank(creator);
        kismet.createPerCodeEnvelope(address(usdc), uint64(block.timestamp + 7 days), 0, "x", s, a);
    }

    function _pair(address s0, address s1, uint128 a0, uint128 a1)
        internal
        pure
        returns (address[] memory s, uint128[] memory a)
    {
        s = new address[](2);
        a = new uint128[](2);
        s[0] = s0;
        s[1] = s1;
        a[0] = a0;
        a[1] = a1;
    }

    function test_CreatePerCode_RevertsOnUnsortedDuplicateAndZeroSigners() public {
        (address[] memory s, uint128[] memory a) = _pair(address(0x20), address(0x10), MIN, MIN);
        _expectPerCodeRevert(s, a, Kismet.SignersNotAscending.selector);
        (s, a) = _pair(address(0x10), address(0x10), MIN, MIN);
        _expectPerCodeRevert(s, a, Kismet.SignersNotAscending.selector);
        (s, a) = _pair(address(0), address(0x10), MIN, MIN);
        _expectPerCodeRevert(s, a, Kismet.InvalidSigner.selector);
        (s, a) = _pair(address(0x10), address(0), MIN, MIN);
        _expectPerCodeRevert(s, a, Kismet.InvalidSigner.selector); // zero anywhere is rejected
    }

    function test_CreatePerCode_RevertsOnMinAmountAndLengthMismatch() public {
        (address[] memory s, uint128[] memory a) = _pair(address(0x10), address(0x20), MIN, MIN - 1);
        _expectPerCodeRevert(s, a, Kismet.InsufficientAmount.selector);
        (s, a) = _pair(address(0x10), address(0x20), MIN, MIN);
        uint128[] memory shortAmounts = new uint128[](1);
        shortAmounts[0] = MIN;
        _expectPerCodeRevert(s, shortAmounts, Kismet.LengthMismatch.selector);
        _perCode(s, a); // exact minimum accepted
    }

    function test_CreatePerCode_RevertsOnEmptyAndTooManyCodes() public {
        _expectPerCodeRevert(new address[](0), new uint128[](0), Kismet.InvalidCodeCount.selector);
        address[] memory s = new address[](1001);
        uint128[] memory a = new uint128[](1001);
        for (uint256 i = 0; i < 1001; ++i) {
            s[i] = address(uint160(0x1000 + i));
            a[i] = MIN;
        }
        _expectPerCodeRevert(s, a, Kismet.InvalidCodeCount.selector);
    }

    function test_CreatePerCode_RevertsOnAmountOverflow() public {
        (address[] memory s, uint128[] memory a) = _pair(address(0x10), address(0x20), type(uint128).max, MIN);
        vm.expectRevert(stdError.arithmeticError);
        vm.prank(creator);
        kismet.createPerCodeEnvelope(address(usdc), uint64(block.timestamp + 1 days), 0, "", s, a);
    }

    function test_CreatePerCode_RevertsOnSharedCreationRules() public {
        (address[] memory s, uint128[] memory a) = _pair(address(0x10), address(0x20), MIN, MIN);
        uint64 ok = uint64(block.timestamp + 1 days);
        vm.startPrank(creator);
        vm.expectRevert(Kismet.TokenNotAllowed.selector);
        kismet.createPerCodeEnvelope(address(0xdead), ok, 0, "", s, a);
        vm.expectPartialRevert(Kismet.InvalidExpiry.selector);
        kismet.createPerCodeEnvelope(address(usdc), uint64(block.timestamp), 0, "", s, a);
        vm.expectRevert(Kismet.InvalidWindow.selector);
        kismet.createPerCodeEnvelope(address(usdc), ok, 59, "", s, a);
        vm.expectRevert(Kismet.BlessingTooLong.selector);
        kismet.createPerCodeEnvelope(address(usdc), ok, 0, string(new bytes(121)), s, a);
        vm.stopPrank();
    }

    function test_CreatePerCode_OneCode() public {
        CodeSet memory c = _buildCodes(1);
        uint64 expiry = uint64(block.timestamp + 3 days);
        vm.expectEmit(true, true, true, true, address(kismet));
        emit Kismet.EnvelopeCreated(
            1, creator, address(usdc), Kismet.Kind.PerCode, Kismet.Split.Equal, c.total, 1, expiry, 0, address(0), address(0), "gift list"
        );
        vm.expectEmit(true, false, false, true, address(kismet));
        emit Kismet.CodesPublished(1, c.signers, c.amounts);
        vm.prank(creator);
        uint256 id = kismet.createPerCodeEnvelope(address(usdc), expiry, 0, "gift list", c.signers, c.amounts);
        Kismet.Envelope memory e = _env(id);
        assertEq(e.codesRoot, c.root);
        assertEq(e.codesRoot, MerkleBuilder_leaf(c.signers[0], c.amounts[0])); // one leaf: root == leaf
        assertEq(e.slots, 1);
        assertEq(e.totalAmount, c.total);
        assertEq(e.remainingAmount, c.total);
        assertEq(uint8(e.kind), uint8(Kismet.Kind.PerCode));
        assertEq(usdc.balanceOf(address(kismet)), c.total);
    }

    function MerkleBuilder_leaf(address s, uint128 a) internal pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(s, a))));
    }

    function test_CreatePerCode_ThousandCodesGasReport() public {
        CodeSet memory c = _buildCodes(1000);
        uint64 expiry = uint64(block.timestamp + 7 days);
        vm.prank(creator);
        uint256 gasBefore = gasleft();
        uint256 id = kismet.createPerCodeEnvelope(address(usdc), expiry, 0, "bulk", c.signers, c.amounts);
        uint256 used = gasBefore - gasleft();
        console2.log("createPerCodeEnvelope(1000 codes) gas:", used);
        assertLt(used, 30_000_000, "1000-code create must fit a 30M block");
        Kismet.Envelope memory e = _env(id);
        assertEq(e.codesRoot, c.root);
        assertEq(e.slots, 1000);
        assertEq(e.totalAmount, c.total);
        assertEq(usdc.balanceOf(address(kismet)), c.total);
    }
}
