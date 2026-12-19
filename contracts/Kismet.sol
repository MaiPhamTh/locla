// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {Hashes} from "@openzeppelin/contracts/utils/cryptography/Hashes.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Kismet
/// @notice Immutable, permissionless envelopes for a constructor-fixed token list.
/// @dev The project pins solc 0.8.28 and the Cancun EVM in foundry.toml.
contract Kismet is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_SLOTS = 500;
    uint256 public constant MAX_CODES = 1000;
    uint256 public constant MAX_DURATION = 365 days;
    uint256 public constant MIN_WINDOW = 60;
    uint256 public constant MAX_WINDOW = 86400;
    uint256 public constant MAX_BLESSING = 120;
    uint256 public constant MAX_REFUND_BATCH = 50;
    uint256 public constant MAX_TOKENS = 8;
    bytes32 private constant CLAIM_TYPEHASH = keccak256("Claim(uint256 envelopeId,address recipient)");

    enum Kind { Shared, Locked, PerCode }
    enum Split { Equal, Lucky }
    enum State { Active, Cancelled, Refunded }
    enum CodeState { Unused, Claimed, Revoked }

    struct TokenInfo {
        bool allowed;
        uint8 decimals;
        uint128 minPerSlot;
    }

    struct Envelope {
        address creator;
        Kind kind;
        Split split;
        State state;
        uint16 slots;
        uint16 claimedCount;
        uint16 revokedCount;
        address token;
        uint32 window;
        uint64 expiry;
        uint64 firstClaimAt;
        uint128 totalAmount;
        uint128 remainingAmount;
        address claimSigner;
        address lockedTo;
        bytes32 seedHash;
        bytes32 codesRoot;
        string blessing;
    }

    struct CreateParams {
        address token;
        Kind kind;
        Split split;
        uint128 totalAmount;
        uint16 slots;
        uint64 expiry;
        uint32 window;
        address claimSigner;
        bytes32 seedHash;
        address lockedTo;
        string blessing;
    }

    mapping(address => TokenInfo) public tokenInfo;
    address[] private _tokens;
    uint256 public nextEnvelopeId = 1;
    // The full envelope, including its string, is exposed through getEnvelope.
    mapping(uint256 => Envelope) internal envelopes;
    mapping(uint256 => mapping(address => bool)) public claimed;
    mapping(uint256 => mapping(address => CodeState)) public codeState;
    mapping(address => uint256[]) private _envelopesOf;

    error InvalidTokenCount();
    error InvalidToken();
    error DuplicateToken();
    error InvalidDecimals();
    error TokenNotAllowed();
    error InvalidKind();
    error InvalidSlots();
    error InvalidSigner();
    error InvalidLockedRecipient();
    error InvalidSplit();
    error InvalidSeed();
    error InvalidExpiry(uint64 expiry);
    error InvalidWindow();
    error BlessingTooLong();
    error InsufficientAmount(uint256 supplied, uint256 required);
    error DepositMismatch(address token, uint256 expected, uint256 received);
    error InvalidCodeCount();
    error LengthMismatch();
    error SignersNotAscending();
    error UnknownEnvelope();
    error NotCreator();
    error NotActive();
    error Expired();
    error NotExpired();
    error NoSlotsLeft();
    error InvalidRecipient();
    error AlreadyClaimed();
    error InvalidSignature(uint256 envelopeId, address expectedSigner);
    error CodeAlreadyUsed();
    error InvalidProof();
    error AmountExceedsRemaining(uint128 amount, uint128 remaining);
    error ClaimsExist();
    error EmptyTopUp();
    error NothingToRefund();
    error RefundBatchTooLarge();

    event TokenAllowed(address indexed token, uint8 decimals, uint128 minPerSlot);
    event EnvelopeCreated(
        uint256 indexed id,
        address indexed creator,
        address indexed token,
        Kind kind,
        Split split,
        uint128 totalAmount,
        uint16 slots,
        uint64 expiry,
        uint32 window,
        address claimSigner,
        address lockedTo,
        string blessing
    );
    event CodesPublished(uint256 indexed id, address[] signers, uint128[] amounts);
    event EnvelopeClaimed(uint256 indexed id, address indexed recipient, uint128 amount);
    event EnvelopeCancelled(uint256 indexed id, address indexed creator, uint128 amount);
    event EnvelopeExtended(uint256 indexed id, uint64 newExpiry);
    event EnvelopeToppedUp(uint256 indexed id, uint128 extraAmount, uint16 extraSlots);
    event EnvelopeRefunded(uint256 indexed id, address indexed creator, address indexed caller, uint128 amount);
    event CodeRevoked(uint256 indexed id, address indexed signer, uint128 amount);

    constructor(address[] memory tokens) EIP712("Kismet", "2") {
        if (tokens.length == 0 || tokens.length > MAX_TOKENS) revert InvalidTokenCount();
        for (uint256 i = 0; i < tokens.length; ++i) {
            address token = tokens[i];
            if (token == address(0)) revert InvalidToken();
            if (tokenInfo[token].allowed) revert DuplicateToken();
            uint8 decimals = IERC20Metadata(token).decimals();
            if (decimals < 2 || decimals > 18) revert InvalidDecimals();
            uint128 minimum = uint128(10 ** uint256(decimals - 2));
            tokenInfo[token] = TokenInfo(true, decimals, minimum);
            _tokens.push(token);
            emit TokenAllowed(token, decimals, minimum);
        }
    }

    function createEnvelope(CreateParams calldata params) external nonReentrant returns (uint256 id) {
        _validateCreation(params.token, params.expiry, params.window, params.blessing);
        if (params.kind == Kind.Shared) {
            if (params.slots == 0 || params.slots > MAX_SLOTS) revert InvalidSlots();
            if (params.claimSigner == address(0)) revert InvalidSigner();
            if (params.lockedTo != address(0)) revert InvalidLockedRecipient();
            if (params.split == Split.Lucky && params.seedHash == bytes32(0)) revert InvalidSeed();
        } else if (params.kind == Kind.Locked) {
            if (params.slots != 1) revert InvalidSlots();
            if (params.lockedTo == address(0)) revert InvalidLockedRecipient();
            if (params.claimSigner != address(0)) revert InvalidSigner();
            if (params.split != Split.Equal) revert InvalidSplit();
            if (params.window != 0) revert InvalidWindow();
        } else {
            revert InvalidKind();
        }
        if (uint256(params.totalAmount) < uint256(params.slots) * tokenInfo[params.token].minPerSlot) {
            revert InsufficientAmount(params.totalAmount, uint256(params.slots) * tokenInfo[params.token].minPerSlot);
        }

        id = nextEnvelopeId++;
        Envelope storage envelope = envelopes[id];
        envelope.creator = msg.sender;
        envelope.token = params.token;
        envelope.kind = params.kind;
        envelope.split = params.split;
        envelope.state = State.Active;
        envelope.slots = params.slots;
        envelope.window = params.window;
        envelope.expiry = params.expiry;
        envelope.totalAmount = params.totalAmount;
        envelope.remainingAmount = params.totalAmount;
        envelope.claimSigner = params.claimSigner;
        envelope.lockedTo = params.lockedTo;
        envelope.seedHash = params.seedHash;
        envelope.blessing = params.blessing;
        _envelopesOf[msg.sender].push(id);

        _emitCreated(id, envelope);
        _deposit(params.token, params.totalAmount);
    }

    function createPerCodeEnvelope(
        address token,
        uint64 expiry,
        uint32 window,
        string calldata blessing,
        address[] calldata signers,
        uint128[] calldata amounts
    ) external nonReentrant returns (uint256 id) {
        _validateCreation(token, expiry, window, blessing);
        (uint128 total, bytes32 root) = _prepareCodes(token, signers, amounts);
        id = nextEnvelopeId++;
        Envelope storage envelope = envelopes[id];
        envelope.creator = msg.sender;
        envelope.token = token;
        envelope.kind = Kind.PerCode;
        envelope.split = Split.Equal;
        envelope.state = State.Active;
        envelope.slots = uint16(signers.length);
        envelope.window = window;
        envelope.expiry = expiry;
        envelope.totalAmount = total;
        envelope.remainingAmount = total;
        envelope.codesRoot = root;
        envelope.blessing = blessing;
        _envelopesOf[msg.sender].push(id);

        _emitCreated(id, envelope);
        emit CodesPublished(id, signers, amounts);
        _deposit(token, total);
    }

    /// @notice Claims the next spot in a shared envelope.
    /// @dev WARNING: Lucky payouts are a deterministic sequence fixed by the creator's committed seed
    /// and claim order (and affected by top-ups), not unpredictable randomness. The first Lucky claim
    /// reveals the seed, making later amounts public. Anyone holding a shared code can claim every
    /// spot using distinct recipient addresses anyway, so claim order gives no extra advantage.
    function claim(
        uint256 id,
        address recipient,
        bytes32 seed,
        bytes calldata signature
    ) external nonReentrant {
        Envelope storage envelope = _activeEnvelope(id);
        if (envelope.kind != Kind.Shared) revert InvalidKind();
        if (block.timestamp >= _effectiveExpiry(envelope)) revert Expired();
        if (envelope.claimedCount >= envelope.slots) revert NoSlotsLeft();
        if (recipient == address(0)) revert InvalidRecipient();
        if (claimed[id][recipient]) revert AlreadyClaimed();
        if (envelope.split == Split.Lucky && keccak256(abi.encodePacked(seed)) != envelope.seedHash) {
            revert InvalidSeed();
        }
        _checkSignature(id, recipient, envelope.claimSigner, signature);
        uint128 amount = _payout(envelope, seed);

        _startWindow(envelope);
        claimed[id][recipient] = true;
        envelope.claimedCount += 1;
        envelope.remainingAmount -= amount;
        emit EnvelopeClaimed(id, recipient, amount);
        IERC20(envelope.token).safeTransfer(recipient, amount);
    }

    function claimLocked(uint256 id) external nonReentrant {
        Envelope storage envelope = _activeEnvelope(id);
        if (envelope.kind != Kind.Locked) revert InvalidKind();
        if (block.timestamp >= envelope.expiry) revert Expired();
        address recipient = envelope.lockedTo;
        if (claimed[id][recipient]) revert AlreadyClaimed();
        uint128 amount = envelope.remainingAmount;
        claimed[id][recipient] = true;
        envelope.claimedCount += 1;
        envelope.remainingAmount = 0;
        emit EnvelopeClaimed(id, recipient, amount);
        IERC20(envelope.token).safeTransfer(recipient, amount);
    }

    function claimCode(
        uint256 id,
        address recipient,
        address signer,
        uint128 amount,
        bytes32[] calldata proof,
        bytes calldata signature
    ) external nonReentrant {
        Envelope storage envelope = _activeEnvelope(id);
        if (envelope.kind != Kind.PerCode) revert InvalidKind();
        if (block.timestamp >= _effectiveExpiry(envelope)) revert Expired();
        if (recipient == address(0)) revert InvalidRecipient();
        if (codeState[id][signer] != CodeState.Unused) revert CodeAlreadyUsed();
        _checkProof(envelope.codesRoot, signer, amount, proof);
        _checkSignature(id, recipient, signer, signature);
        if (amount > envelope.remainingAmount) revert AmountExceedsRemaining(amount, envelope.remainingAmount);

        _startWindow(envelope);
        codeState[id][signer] = CodeState.Claimed;
        envelope.claimedCount += 1;
        envelope.remainingAmount -= amount;
        emit EnvelopeClaimed(id, recipient, amount);
        IERC20(envelope.token).safeTransfer(recipient, amount);
    }

    function cancel(uint256 id) external nonReentrant {
        Envelope storage envelope = _activeEnvelope(id);
        if (msg.sender != envelope.creator) revert NotCreator();
        if (envelope.claimedCount != 0) revert ClaimsExist();
        uint128 amount = envelope.remainingAmount;
        envelope.state = State.Cancelled;
        envelope.remainingAmount = 0;
        emit EnvelopeCancelled(id, envelope.creator, amount);
        if (amount != 0) IERC20(envelope.token).safeTransfer(envelope.creator, amount);
    }

    function extend(uint256 id, uint64 newExpiry) external {
        Envelope storage envelope = _activeEnvelope(id);
        if (msg.sender != envelope.creator) revert NotCreator();
        if (block.timestamp >= _effectiveExpiry(envelope)) revert Expired();
        if (newExpiry <= envelope.expiry || uint256(newExpiry) > block.timestamp + MAX_DURATION) {
            revert InvalidExpiry(newExpiry);
        }
        envelope.expiry = newExpiry;
        emit EnvelopeExtended(id, newExpiry);
    }

    function topUp(uint256 id, uint128 extraAmount, uint16 extraSlots) external nonReentrant {
        Envelope storage envelope = _activeEnvelope(id);
        if (msg.sender != envelope.creator) revert NotCreator();
        if (envelope.kind != Kind.Shared) revert InvalidKind();
        if (block.timestamp >= _effectiveExpiry(envelope)) revert Expired();
        if (extraAmount == 0 && extraSlots == 0) revert EmptyTopUp();
        uint256 newSlots = uint256(envelope.slots) + extraSlots;
        if (newSlots <= envelope.claimedCount) revert NoSlotsLeft();
        if (newSlots > MAX_SLOTS) revert InvalidSlots();
        uint128 newRemaining = envelope.remainingAmount + extraAmount;
        if (uint256(newRemaining) < (newSlots - envelope.claimedCount) * tokenInfo[envelope.token].minPerSlot) {
            revert InsufficientAmount(newRemaining, (newSlots - envelope.claimedCount) * tokenInfo[envelope.token].minPerSlot);
        }
        envelope.slots = uint16(newSlots);
        envelope.totalAmount += extraAmount;
        envelope.remainingAmount = newRemaining;
        emit EnvelopeToppedUp(id, extraAmount, extraSlots);
        if (extraAmount != 0) _deposit(envelope.token, extraAmount);
    }

    function refund(uint256 id) external nonReentrant {
        Envelope storage envelope = _activeEnvelope(id);
        if (block.timestamp < _effectiveExpiry(envelope)) revert NotExpired();
        uint128 amount = envelope.remainingAmount;
        if (amount == 0) revert NothingToRefund();
        envelope.state = State.Refunded;
        envelope.remainingAmount = 0;
        emit EnvelopeRefunded(id, envelope.creator, msg.sender, amount);
        IERC20(envelope.token).safeTransfer(envelope.creator, amount);
    }

    function refundMany(uint256[] calldata ids) external nonReentrant returns (uint256 count) {
        if (ids.length > MAX_REFUND_BATCH) revert RefundBatchTooLarge();
        for (uint256 i = 0; i < ids.length; ++i) {
            uint256 id = ids[i];
            Envelope storage envelope = envelopes[id];
            uint128 amount = envelope.remainingAmount;
            if (
                envelope.creator == address(0) || envelope.state != State.Active || amount == 0
                    || block.timestamp < _effectiveExpiry(envelope)
            ) continue;
            // Deliberate interaction-before-effects exception, protected by the lock.
            if (!IERC20(envelope.token).trySafeTransfer(envelope.creator, amount)) continue;
            envelope.state = State.Refunded;
            envelope.remainingAmount = 0;
            count += 1;
            emit EnvelopeRefunded(id, envelope.creator, msg.sender, amount);
        }
    }

    function revokeCode(
        uint256 id,
        address signer,
        uint128 amount,
        bytes32[] calldata proof
    ) external nonReentrant {
        Envelope storage envelope = _activeEnvelope(id);
        if (msg.sender != envelope.creator) revert NotCreator();
        if (envelope.kind != Kind.PerCode) revert InvalidKind();
        if (codeState[id][signer] != CodeState.Unused) revert CodeAlreadyUsed();
        _checkProof(envelope.codesRoot, signer, amount, proof);
        codeState[id][signer] = CodeState.Revoked;
        envelope.revokedCount += 1;
        envelope.remainingAmount -= amount;
        emit CodeRevoked(id, signer, amount);
        IERC20(envelope.token).safeTransfer(envelope.creator, amount);
    }

    function getEnvelope(uint256 id) external view returns (Envelope memory) {
        return envelopes[id];
    }

    function effectiveExpiry(uint256 id) external view returns (uint256) {
        return _effectiveExpiry(envelopes[id]);
    }

    function claimDigest(uint256 id, address recipient) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(CLAIM_TYPEHASH, id, recipient)));
    }

    function hasClaimed(uint256 id, address addr) external view returns (bool) {
        return claimed[id][addr];
    }

    function codeStatus(uint256 id, address signer) external view returns (CodeState) {
        return codeState[id][signer];
    }

    function envelopesOf(address creator) external view returns (uint256[] memory) {
        return _envelopesOf[creator];
    }

    function allowedTokens() external view returns (address[] memory) {
        return _tokens;
    }

    function _activeEnvelope(uint256 id) private view returns (Envelope storage envelope) {
        envelope = envelopes[id];
        if (envelope.creator == address(0)) revert UnknownEnvelope();
        if (envelope.state != State.Active) revert NotActive();
    }

    function _validateCreation(address token, uint64 expiry, uint32 window, string calldata blessing) private view {
        if (!tokenInfo[token].allowed) revert TokenNotAllowed();
        if (expiry <= block.timestamp || uint256(expiry) > block.timestamp + MAX_DURATION) revert InvalidExpiry(expiry);
        if (window != 0 && (window < MIN_WINDOW || window > MAX_WINDOW)) revert InvalidWindow();
        if (bytes(blessing).length > MAX_BLESSING) revert BlessingTooLong();
    }

    function _deposit(address token, uint128 amount) private {
        IERC20 asset = IERC20(token);
        uint256 beforeBalance = asset.balanceOf(address(this));
        asset.safeTransferFrom(msg.sender, address(this), amount);
        uint256 afterBalance = asset.balanceOf(address(this));
        uint256 received = afterBalance >= beforeBalance ? afterBalance - beforeBalance : 0;
        if (afterBalance < beforeBalance || received != amount) revert DepositMismatch(token, amount, received);
    }

    function _effectiveExpiry(Envelope storage envelope) private view returns (uint256) {
        uint256 absoluteExpiry = envelope.expiry;
        if (envelope.window == 0 || envelope.claimedCount == 0) return absoluteExpiry;
        uint256 timedExpiry = uint256(envelope.firstClaimAt) + envelope.window;
        return timedExpiry < absoluteExpiry ? timedExpiry : absoluteExpiry;
    }

    function _startWindow(Envelope storage envelope) private {
        if (envelope.window != 0 && envelope.claimedCount == 0) {
            // Every successful claim precedes a uint64 absolute expiry.
            envelope.firstClaimAt = uint64(block.timestamp);
        }
    }

    /// @dev WARNING: The Lucky split is a deterministic sequence fixed by the creator's committed
    /// seed and claim order (and affected by top-ups), not unpredictable randomness. The first Lucky
    /// claim reveals the seed, making later amounts public. Anyone holding a shared code can claim
    /// every spot using distinct recipient addresses anyway, so claim order gives no extra advantage.
    function _payout(Envelope storage envelope, bytes32 seed) private view returns (uint128) {
        uint256 remaining = envelope.remainingAmount;
        uint256 slotsLeft = uint256(envelope.slots) - envelope.claimedCount;
        if (slotsLeft == 1) return uint128(remaining);
        if (envelope.split == Split.Equal) return uint128(remaining / slotsLeft);
        uint256 minimum = tokenInfo[envelope.token].minPerSlot;
        uint256 cap = 2 * remaining / slotsLeft;
        uint256 reservedCap = remaining - (slotsLeft - 1) * minimum;
        if (cap > reservedCap) cap = reservedCap;
        uint256 random = uint256(keccak256(abi.encode(seed, uint256(envelope.claimedCount))));
        return uint128(minimum + random % (cap - minimum + 1));
    }

    function _checkSignature(uint256 id, address recipient, address signer, bytes calldata signature) private view {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(claimDigest(id, recipient), signature);
        if (err != ECDSA.RecoverError.NoError || recovered != signer) revert InvalidSignature(id, signer);
    }

    function _prepareCodes(
        address token,
        address[] calldata signers,
        uint128[] calldata amounts
    ) private view returns (uint128 total, bytes32 root) {
        uint256 length = signers.length;
        if (length == 0 || length > MAX_CODES) revert InvalidCodeCount();
        if (length != amounts.length) revert LengthMismatch();
        bytes32[] memory nodes = new bytes32[](length);
        address previous;
        uint128 minimum = tokenInfo[token].minPerSlot;
        for (uint256 i = 0; i < length; ++i) {
            if (signers[i] == address(0)) revert InvalidSigner();
            if (signers[i] <= previous) revert SignersNotAscending();
            if (amounts[i] < minimum) revert InsufficientAmount(amounts[i], minimum);
            previous = signers[i];
            total += amounts[i];
            nodes[i] = _leaf(signers[i], amounts[i]);
        }
        root = _root(nodes);
    }

    function _leaf(address signer, uint128 amount) private pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(signer, amount))));
    }

    function _checkProof(bytes32 root, address signer, uint128 amount, bytes32[] calldata proof) private pure {
        // A neighbour-paired tree of at most 1000 leaves has at most 10 siblings.
        // Bound verification work before calling the library's proof loop.
        if (proof.length > 10) revert InvalidProof();
        if (!MerkleProof.verify(proof, root, _leaf(signer, amount))) revert InvalidProof();
    }

    function _root(bytes32[] memory nodes) private pure returns (bytes32) {
        uint256 length = nodes.length;
        while (length > 1) {
            uint256 output;
            for (uint256 i = 0; i < length; i += 2) {
                nodes[output] = i + 1 < length
                    ? Hashes.commutativeKeccak256(nodes[i], nodes[i + 1])
                    : nodes[i];
                output += 1;
            }
            length = output;
        }
        return nodes[0];
    }

    function _emitCreated(uint256 id, Envelope storage envelope) private {
        emit EnvelopeCreated(
            id,
            envelope.creator,
            envelope.token,
            envelope.kind,
            envelope.split,
            envelope.totalAmount,
            envelope.slots,
            envelope.expiry,
            envelope.window,
            envelope.claimSigner,
            envelope.lockedTo,
            envelope.blessing
        );
    }
}
