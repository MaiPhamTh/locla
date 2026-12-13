// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title LocLa
/// @notice Signature-authorized USDC red envelopes for Arc Testnet.
/// @dev Assumes USDC uses six decimals. EIP-712 domain fields are exposed by
/// the inherited eip712Domain(). Lucky uses a creator-committed seed derived
/// from the secret code off-chain. The Nth claim's payout is fixed at creation
/// and cannot be influenced by claimer address or timing. The first Lucky claim
/// reveals the seed, making later amounts public; claiming still requires
/// authorization by the signer key.
contract LocLa is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Mode { Equal, Lucky }

    struct Envelope {
        address creator;
        address claimSigner;
        bytes32 seedHash;
        Mode mode;
        uint32 slots;
        uint32 claimedCount;
        uint64 expiry;
        uint128 totalAmount;
        uint128 remainingAmount;
        bool refunded;
        string blessing;
    }

    error ZeroAddress();
    error InvalidSlots();
    error InvalidExpiry();
    error BlessingTooLong();
    error InsufficientAmount();
    error UnexpectedReceivedAmount();
    error EnvelopeNotFound();
    error AlreadyRefunded();
    error EnvelopeExpired();
    error EnvelopeNotExpired();
    error NoSlotsRemaining();
    error AlreadyClaimed();
    error InvalidSignature();
    error InvalidSeed();
    error NotCreator();
    error NothingToRefund();

    event EnvelopeCreated(
        uint256 indexed id,
        address indexed creator,
        address claimSigner,
        uint128 totalAmount,
        uint32 slots,
        Mode mode,
        uint64 expiry,
        string blessing
    );
    event EnvelopeClaimed(uint256 indexed id, address indexed recipient, uint256 amount);
    event EnvelopeRefunded(uint256 indexed id, address indexed creator, uint256 amount);

    uint256 private constant MIN_AMOUNT = 10_000;
    bytes32 private constant CLAIM_TYPEHASH =
        keccak256("Claim(uint256 envelopeId,address recipient)");

    /// @notice The six-decimal USDC token used for all envelopes.
    IERC20 public immutable usdc;
    /// @notice The identifier that will be assigned to the next envelope.
    uint256 public nextEnvelopeId = 1;
    /// @notice Envelope data indexed by identifier; use getEnvelope for existence checks.
    mapping(uint256 => Envelope) public envelopes;
    /// @notice Whether a recipient has claimed from an envelope.
    mapping(uint256 => mapping(address => bool)) public claimed;
    mapping(address => uint256[]) private _envelopesOf;

    /// @notice Initializes the USDC token and the LocLa version 1 EIP-712 domain.
    /// @param usdc_ The nonzero address of the six-decimal USDC token.
    constructor(IERC20 usdc_) EIP712("LocLa", "1") {
        if (address(usdc_) == address(0)) revert ZeroAddress();
        usdc = usdc_;
    }

    /// @notice Funds a new red envelope using the caller's USDC allowance.
    /// @param claimSigner The address authorizing individual recipients.
    /// @param totalAmount The total USDC funding in six-decimal base units.
    /// @param slots The number of recipients, from 1 through 500.
    /// @param mode Equal or Lucky distribution.
    /// @param seedHash keccak256(abi.encode(seed)) for a seed derived from the secret code
    /// off-chain; must be nonzero for Lucky, and is stored as given for Equal.
    /// @param expiry A future timestamp no more than 365 days away.
    /// @param blessing A message of at most 120 bytes.
    /// @return id The identifier of the created envelope.
    function createEnvelope(
        address claimSigner,
        uint128 totalAmount,
        uint32 slots,
        Mode mode,
        bytes32 seedHash,
        uint64 expiry,
        string calldata blessing
    ) external nonReentrant returns (uint256 id) {
        if (claimSigner == address(0)) revert ZeroAddress();
        if (slots == 0 || slots > 500) revert InvalidSlots();
        if (mode == Mode.Lucky && seedHash == bytes32(0)) revert InvalidSeed();
        if (expiry <= block.timestamp || expiry > block.timestamp + 365 days) {
            revert InvalidExpiry();
        }
        if (bytes(blessing).length > 120) revert BlessingTooLong();
        if (totalAmount < uint128(slots) * 10_000) revert InsufficientAmount();

        uint256 balanceBefore = usdc.balanceOf(address(this));
        usdc.safeTransferFrom(msg.sender, address(this), totalAmount);
        uint256 balanceAfter = usdc.balanceOf(address(this));
        if (balanceAfter < balanceBefore || balanceAfter - balanceBefore != totalAmount) {
            revert UnexpectedReceivedAmount();
        }

        id = nextEnvelopeId++;
        Envelope storage env = envelopes[id];
        env.creator = msg.sender;
        env.claimSigner = claimSigner;
        env.seedHash = seedHash;
        env.mode = mode;
        env.slots = slots;
        env.expiry = expiry;
        env.totalAmount = totalAmount;
        env.remainingAmount = totalAmount;
        env.blessing = blessing;
        _envelopesOf[msg.sender].push(id);

        emit EnvelopeCreated(id, msg.sender, claimSigner, totalAmount, slots, mode, expiry, blessing);
    }

    /// @notice Claims USDC for a recipient authorized by the envelope's signer.
    /// @dev Anyone may submit the transaction; the signature binds the recipient, not the seed.
    /// Lucky payouts depend on the committed seed and claim order, not address or timing.
    /// The first Lucky claim reveals the seed so later amounts become public, but claiming
    /// still requires authorization by the signer key.
    /// @param id The envelope identifier.
    /// @param recipient The nonzero recipient bound into the signature.
    /// @param seed The seed derived from the secret code off-chain; must match the Lucky
    /// commitment and is ignored for Equal mode.
    /// @param signature An EIP-712 Claim(uint256 envelopeId,address recipient) signature.
    function claim(uint256 id, address recipient, bytes32 seed, bytes calldata signature) external nonReentrant {
        Envelope storage env = _getEnvelope(id);
        if (env.refunded) revert AlreadyRefunded();
        if (block.timestamp >= env.expiry) revert EnvelopeExpired();
        if (env.claimedCount >= env.slots) revert NoSlotsRemaining();
        if (recipient == address(0)) revert ZeroAddress();
        if (claimed[id][recipient]) revert AlreadyClaimed();
        if (env.mode == Mode.Lucky && keccak256(abi.encode(seed)) != env.seedHash) revert InvalidSeed();

        (address signer, ECDSA.RecoverError recoveryError, ) =
            ECDSA.tryRecover(claimDigest(id, recipient), signature);
        if (recoveryError != ECDSA.RecoverError.NoError || signer != env.claimSigner) {
            revert InvalidSignature();
        }

        uint256 amount = _claimAmount(env, seed);
        claimed[id][recipient] = true;
        env.claimedCount++;
        env.remainingAmount -= uint128(amount);

        usdc.safeTransfer(recipient, amount);
        emit EnvelopeClaimed(id, recipient, amount);
    }

    /// @notice Returns an expired envelope's unclaimed USDC to its creator.
    /// @param id The envelope identifier; only its creator may call.
    function refund(uint256 id) external nonReentrant {
        Envelope storage env = _getEnvelope(id);
        if (msg.sender != env.creator) revert NotCreator();
        if (block.timestamp < env.expiry) revert EnvelopeNotExpired();
        if (env.refunded) revert AlreadyRefunded();
        uint256 amount = env.remainingAmount;
        if (amount == 0) revert NothingToRefund();

        env.refunded = true;
        env.remainingAmount = 0;

        usdc.safeTransfer(env.creator, amount);
        emit EnvelopeRefunded(id, env.creator, amount);
    }

    /// @notice Returns all data for an existing envelope.
    /// @param id The envelope identifier.
    /// @return The envelope data; nonexistent identifiers revert EnvelopeNotFound.
    function getEnvelope(uint256 id) external view returns (Envelope memory) {
        return _getEnvelope(id);
    }

    /// @notice Returns whether an address has claimed from an envelope.
    /// @param id The envelope identifier.
    /// @param addr The recipient to query.
    /// @return Whether the recipient has already claimed.
    function hasClaimed(uint256 id, address addr) external view returns (bool) {
        return claimed[id][addr];
    }

    /// @notice Lists the identifiers of envelopes created by an address.
    /// @param creator The envelope creator to query.
    /// @return The creator's envelope identifiers in creation order.
    function envelopesOf(address creator) external view returns (uint256[] memory) {
        return _envelopesOf[creator];
    }

    /// @notice Returns the EIP-712 digest to sign for a claim.
    /// @param id The envelope identifier encoded as envelopeId.
    /// @param recipient The recipient authorized by the signature.
    /// @return The digest bound to this contract, chain, and LocLa version 1 domain.
    function claimDigest(uint256 id, address recipient) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(CLAIM_TYPEHASH, id, recipient)));
    }

    function _getEnvelope(uint256 id) private view returns (Envelope storage env) {
        if (id == 0 || id >= nextEnvelopeId) revert EnvelopeNotFound();
        return envelopes[id];
    }

    function _claimAmount(Envelope storage env, bytes32 seed)
        private
        view
        returns (uint256)
    {
        uint256 slotsLeft = uint256(env.slots) - env.claimedCount;
        uint256 remainingAmount = env.remainingAmount;
        if (slotsLeft == 1) return remainingAmount;
        if (env.mode == Mode.Equal) return remainingAmount / slotsLeft;

        uint256 maxAmount = remainingAmount - (slotsLeft - 1) * MIN_AMOUNT;
        uint256 cap = 2 * remainingAmount / slotsLeft;
        if (cap > maxAmount) cap = maxAmount;
        // Funding and the reserved minimum keep cap >= MIN_AMOUNT.
        uint256 rand = uint256(keccak256(abi.encode(seed, env.claimedCount)));
        return MIN_AMOUNT + rand % (cap - MIN_AMOUNT + 1);
    }
}
