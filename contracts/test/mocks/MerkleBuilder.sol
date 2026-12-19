// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @notice Independent re-implementation of the Kismet tree (sorted-pair hashing, odd node promoted,
/// double-hashed leaves) used by tests. Deliberately does not import OpenZeppelin's Hashes.
library MerkleBuilder {
    function leaf(address signer, uint128 amount) internal pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(signer, amount))));
    }

    function pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function leaves(address[] memory signers, uint128[] memory amounts) internal pure returns (bytes32[] memory out) {
        out = new bytes32[](signers.length);
        for (uint256 i = 0; i < signers.length; ++i) {
            out[i] = leaf(signers[i], amounts[i]);
        }
    }

    function root(bytes32[] memory nodes) internal pure returns (bytes32) {
        bytes32[] memory level = _copy(nodes);
        uint256 length = level.length;
        while (length > 1) {
            uint256 out;
            for (uint256 i = 0; i < length; i += 2) {
                level[out++] = i + 1 < length ? pair(level[i], level[i + 1]) : level[i];
            }
            length = out;
        }
        return level[0];
    }

    /// @dev Proofs for every leaf; built level by level (O(n log n)).
    function proofs(bytes32[] memory nodes) internal pure returns (bytes32[][] memory result) {
        uint256 n = nodes.length;
        result = new bytes32[][](n);
        uint256[] memory pos = new uint256[](n); // position of each leaf in the current level
        uint256[] memory counts = new uint256[](n);
        bytes32[][] memory tmp = new bytes32[][](n);
        for (uint256 i = 0; i < n; ++i) {
            pos[i] = i;
            tmp[i] = new bytes32[](11);
        }
        bytes32[] memory level = _copy(nodes);
        uint256 length = n;
        while (length > 1) {
            for (uint256 i = 0; i < n; ++i) {
                uint256 sib = pos[i] ^ 1;
                if (sib < length) tmp[i][counts[i]++] = level[sib];
                pos[i] = pos[i] / 2;
            }
            uint256 out;
            for (uint256 i = 0; i < length; i += 2) {
                level[out++] = i + 1 < length ? pair(level[i], level[i + 1]) : level[i];
            }
            length = out;
        }
        for (uint256 i = 0; i < n; ++i) {
            bytes32[] memory p = new bytes32[](counts[i]);
            for (uint256 j = 0; j < counts[i]; ++j) {
                p[j] = tmp[i][j];
            }
            result[i] = p;
        }
    }

    function _copy(bytes32[] memory a) private pure returns (bytes32[] memory b) {
        b = new bytes32[](a.length);
        for (uint256 i = 0; i < a.length; ++i) {
            b[i] = a[i];
        }
    }
}
