## Implementation Plan: Lộc Lá

### Summary
**Lộc Lá** là dapp gửi lì xì USDC trên Arc Testnet. Người tạo nạp USDC vào một bao lì xì và nhận về một mã. Bạn bè nhập mã (hoặc mở link) để nhận lộc.

Tên "Lộc lá" là cách nói quen thuộc của người Việt cho may mắn và quà đầu năm. Tên không nói thẳng nghiệp vụ nên khó trùng. Tagline: "Gói lộc, gửi nhà."
Phương án tên khác: Bao Bao, Tí Tách, Xì Xụp.

### Architecture
- Blockchain: Arc Testnet (chain ID 5042002). USDC là token gas và cũng là token lì xì (ERC-20 6 decimals, đọc địa chỉ/decimals từ `@/onchain-facts`). Chỉ dùng testnet. Người nhận cần ít USDC testnet (https://faucet.circle.com) để trả gas.
- Contract `LocLa.sol` (không owner, không upgrade, USDC cố định trong constructor):
  - `createEnvelope(claimSigner, totalAmount, slots, mode, expiry, blessing)`: kéo USDC bằng transferFrom. `claimSigner` là địa chỉ công khai suy ra từ mã bí mật. `mode` = Equal (chia đều) hoặc Lucky (ngẫu nhiên, tối thiểu 0.01 USDC mỗi người, người cuối nhận phần còn lại). `blessing` là lời chúc ngắn, giới hạn độ dài.
  - `claim(envelopeId, recipient, signature)`: kiểm tra chữ ký EIP-712 `Claim(envelopeId, recipient)` do khóa suy ra từ mã ký. Chữ ký gắn với recipient nên không thể front-run để đổi người nhận. Mỗi địa chỉ nhận một lần mỗi bao. Từ chối khi hết hạn hoặc hết suất.
  - `refund(envelopeId)`: chỉ người tạo, chỉ sau hạn, hoàn phần chưa nhận.
  - View: `getEnvelope`, `hasClaimed`, `envelopesOf(creator)`.
  - Event: `EnvelopeCreated`, `EnvelopeClaimed`, `EnvelopeRefunded`.
  - OpenZeppelin `EIP712`, `ECDSA`, `SafeERC20`, `ReentrancyGuard`.
  - Chế độ Lucky dùng ngẫu nhiên từ dữ liệu block, không an toàn trước thao túng. Chấp nhận cho testnet vui và UI ghi chú rõ.
  - Rà soát bảo mật mức cân bằng trước khi triển khai (không thay thế kiểm toán độc lập).
- Mã lì xì: trình duyệt sinh secret ngẫu nhiên (16 ký tự base32, ~80 bit), suy ra khóa riêng rồi địa chỉ `claimSigner` đưa lên contract. Secret không bao giờ lên chain. Mã dạng `LOC-<id>-XXXX-XXXX-XXXX-XXXX`. Link chia sẻ đặt secret sau dấu `#` để không gửi lên server.
- Frontend: React, Tailwind, wagmi, viem, ConnectKit, framer-motion, sonner, lucide-react (đã có trong package.json).
- Giao diện: vui tươi, nhiều màu, thân thiện. Đỏ cờ, vàng kim, hồng đào, xanh ngọc. Bo góc lớn, bao lì xì hoạt hình, toàn bộ tiếng Việt. Chọn nhanh số tiền, số suất, lời chúc mẫu ("Vạn sự như ý", "An khang thịnh vượng").
- Wallet: ConnectKit với `injected()` trong `src/config.ts`. Bắt buộc đúng mạng Arc Testnet, có nút chuyển mạng.

### Files to Create/Modify
1. `contracts/LocLa.sol`: contract lì xì (tạo, nhận bằng chữ ký, hoàn tiền).
2. `src/lib/loc.ts`: sinh secret, tạo/phân tích mã `LOC-…`, suy ra khóa và địa chỉ `claimSigner`, ký typed data `Claim`, tạo link chia sẻ.
3. `src/lib/locla.ts`: ABI, địa chỉ contract (từ `VITE_LOCLA_ADDRESS`), kiểu `Envelope`.
4. `src/components/EnvelopeArt.tsx`: bao lì xì hoạt hình (đóng, mở, trống).
5. `src/components/CreateEnvelope.tsx`: form tạo bao (số tiền, số suất, chia đều/may mắn, hạn dùng, lời chúc). Approve rồi tạo, hiện mã, link, nút sao chép.
6. `src/components/ClaimEnvelope.tsx`: nhập mã hoặc mở link, xem trước bao, bấm nhận, pháo giấy và số tiền nhận.
7. `src/components/MyEnvelopes.tsx`: "Tủ lộc" gồm bao đã tạo (đã nhận bao nhiêu, hoàn tiền khi hết hạn) và bao đã nhận. Secret bao đã tạo lưu `localStorage`.
8. `src/components/Header.tsx`: logo Lộc Lá, ConnectKit, số dư USDC (một số dư, dạng ERC-20 6 decimals), kiểm tra mạng.
9. `src/App.tsx`: bố cục và 3 tab "Gói lộc", "Nhận lộc", "Tủ lộc". Tự chuyển sang tab nhận khi URL có `#nhan=...`.
10. `src/index.css`, `tailwind.config.js`: bảng màu, font, animation.
11. `index.html`: tiêu đề "Lộc Lá" và mô tả.
12. `.env`: thêm `VITE_LOCLA_ADDRESS` sau khi triển khai (chỉ giá trị công khai).

### Build Sequence
1. Viết `contracts/LocLa.sol`, compile bằng `forge build`.
2. Rà soát bảo mật mức cân bằng, sửa phát hiện nếu có, chạy Slither.
3. Kiểm thử trên fork Arc Testnet: tạo bao Equal/Lucky, nhận chữ ký đúng/sai, nhận hai lần, nhận sau hạn, hoàn tiền trước/sau hạn.
4. Triển khai lên Arc Testnet, lưu địa chỉ vào `.env` (`VITE_LOCLA_ADDRESS`) và ABI vào `src/lib/locla.ts`.
5. Viết `src/lib/loc.ts` (mã, khóa, chữ ký), kiểm tra đường tạo mã, ký, nhận.
6. Dựng giao diện nền: `index.css`, `tailwind.config.js`, `EnvelopeArt`, `Header`, khung `App.tsx`.
7. Dựng `CreateEnvelope`: approve USDC, `createEnvelope`, đọc `envelopeId` từ event, hiện mã và link.
8. Dựng `ClaimEnvelope`: phân tích mã, đọc bao, ký, gửi `claim`, hiệu ứng thành công.
9. Dựng `MyEnvelopes` (tạo, nhận, hoàn tiền).
10. Xử lý trạng thái lỗi/rỗng: sai mạng, thiếu USDC, mã sai, hết hạn, hết suất, đã nhận. Liên kết explorer cho mỗi giao dịch.
11. Chạy typecheck và lint, thử toàn bộ luồng trong preview.

### Done When
- [ ] `LocLa.sol` đã triển khai trên Arc Testnet, rà soát bảo mật không còn phát hiện nghiêm trọng chưa xử lý.
- [ ] Tạo được bao lì xì (chia đều và may mắn) và nhận mã cùng link chia sẻ.
- [ ] Ví khác nhập mã (hoặc mở link) nhận đúng số USDC. Nhận lần hai cùng ví bị từ chối với thông báo rõ.
- [ ] Mã sai, bao hết hạn, bao hết suất đều hiện thông báo tiếng Việt dễ hiểu.
- [ ] Người tạo hoàn tiền được phần chưa nhận sau khi hết hạn.
- [ ] Giao diện tiếng Việt, nhiều màu, chỉ hiện một số dư USDC, có liên kết explorer cho giao dịch.
- [ ] Typecheck và lint sạch.

## Ready to build?
