## Implementation Plan: Kismet Share and Insights

### Summary
Thêm vào Kismet: danh sách người đã nhận cho người gửi, mã QR, thẻ ảnh chia sẻ, nút chia sẻ mạng xã hội, và verify contract trên explorer. Không đổi contract và không triển khai lại, các bao hiện có vẫn dùng bình thường.

### Architecture
- Blockchain: Arc Testnet. Contract `LocLa` giữ nguyên, chỉ đọc thêm sự kiện `EnvelopeClaimed` và `EnvelopeCreated`.
- Contract: không sửa. Chỉ verify mã nguồn trên Blockscout bằng `forge verify-contract`, dự phòng bằng standard JSON input.
- Dữ liệu claim: `src/lib/claims.ts` lấy log theo `id` (topic1). Nguồn chính là Blockscout API (kiểm tra CORS khi làm), dự phòng là `getLogs` RPC chia đoạn <=9.999 block từ block tạo bao (RPC công khai giới hạn 10.000 block mỗi lần). Kết quả lưu đệm trong `localStorage` theo từng bao để lần sau chỉ quét phần mới.
- QR: thư viện nhỏ không phụ thuộc `uqr` (kiểm tra bản mới nhất bằng `npm view uqr version`). Dùng ma trận QR để vẽ SVG trên giao diện và vẽ canvas cho thẻ ảnh.
- Thẻ ảnh: vẽ bằng canvas, xuất PNG 1080x1350, không thêm thư viện. Chờ `document.fonts.load` xong rồi mới vẽ. Chia sẻ file bằng `navigator.share` khi hỗ trợ, nếu không thì tải về.
- Nút chia sẻ: URL intent cho Telegram, WhatsApp, email, SMS, X; luôn `encodeURIComponent`, mở tab mới với `rel="noopener noreferrer"`. Link riêng tư (có mã) chỉ dùng cho tin nhắn riêng; X và Discord công khai chỉ chia sẻ link giới thiệu app, không chứa mã.
- Bảo mật: mã và link là bearer (ai có là nhận được). Link luôn tạo bằng `buildShareLink()` từ `src/lib/share.ts` (không ghi đè file này), mã nằm sau `#`, không lưu URL đã dựng.
- Frontend: React, Tailwind, wagmi, viem, ConnectKit như hiện tại. Mọi chữ mới vào `src/i18n/en.ts`.
- Wallet: ConnectKit mặc định, không đổi.

### Files to Create/Modify
1. `src/lib/claims.ts`: lấy và giải mã các lượt nhận của một bao (Blockscout trước, RPC dự phòng, lưu đệm).
2. `src/hooks/useEnvelopeClaims.ts`: hook react-query, tự làm mới 15 giây.
3. `src/components/ClaimsList.tsx`: danh sách người nhận (ví rút gọn có link explorer, số tiền, thời gian), huy hiệu "Luckiest" ở lucky draw, trạng thái trống và đang tải.
4. `src/components/QrCode.tsx`: QR dạng SVG, nền sáng, vùng yên tĩnh đủ rộng, có nhãn cho trình đọc màn hình.
5. `src/lib/envelopeCard.ts`: vẽ thẻ ảnh phong bì bằng canvas (phong bì, số tiền, lời chúc, QR, mã).
6. `src/lib/shareIntents.ts`: tạo URL chia sẻ cho từng mạng; hàm riêng cho "link riêng tư" và "link giới thiệu app, không mã".
7. `src/components/ShareActions.tsx`: hàng nút Telegram, WhatsApp, Email, SMS, X, Lưu ảnh, Chia sẻ hệ thống; có cảnh báo bearer.
8. `src/components/CodeCard.tsx` (sửa): thêm QR và `ShareActions`, nhận thêm thông tin bao (số tiền, lời chúc, số suất, kiểu chia).
9. `src/components/CreateEnvelope.tsx` (sửa): truyền thông tin bao vào `CodeCard` ở màn hình thành công, lưu block tạo bao vào đệm.
10. `src/components/MyEnvelopes.tsx` (sửa): mục "Claims (n)" mở rộng cho mỗi bao, truyền thông tin bao vào `CodeCard`.
11. `src/i18n/en.ts` (sửa): thêm chuỗi cho phần mới.
12. `index.html` (sửa): thẻ Open Graph và Twitter card tĩnh, trỏ về `https://kismetlax.netlify.app` (không chứa dữ liệu bao nào).
13. `package.json` (sửa): thêm `uqr`.
14. `README.md`, `AGENTS.md` (sửa): ghi tính năng mới, lệnh verify, ghi chú nguồn dữ liệu claim.
15. `src/lib/shareIntents.test.ts`, `src/lib/claims.test.ts` (mới, tùy chọn): kiểm thử hàm thuần bằng `bun test`.

### Build Sequence
1. Verify contract: `forge verify-contract 0x8e3ea939373861ca323b0f124d133af9cfdabc55 contracts/LocLa.sol:LocLa --chain-id 5042002 --verifier blockscout --verifier-url https://explorer.testnet.arc.io/api/ --compiler-version 0.8.28 --evm-version cancun --num-of-optimizations 200 --constructor-args $(cast abi-encode "constructor(address)" 0x3600000000000000000000000000000000000000) --watch`. Nếu lỗi thì chạy `--show-standard-json-input` và nộp thủ công tại `explorer.testnet.arc.io/contract-verification`. Xác nhận bằng cách mở API contract thấy `is_verified: true`.
2. Dữ liệu claim: viết `claims.ts` và hook. Thử Blockscout bằng `curl` rồi `fetch` từ trình duyệt để kiểm tra CORS; nếu bị chặn thì RPC dự phòng thành đường chính. Kiểm tra bằng bao #1 đã có một lượt nhận.
3. `ClaimsList` và nối vào `MyEnvelopes` (mở rộng, tải khi mở).
4. QR: thêm `uqr`, viết `QrCode.tsx`, đưa vào `CodeCard`. Quét thử bằng điện thoại, link mở đúng và mã nằm sau `#`.
5. Thẻ ảnh: viết `envelopeCard.ts`, nút "Save image". Kiểm tra phông và QR quét được trên ảnh đã xuất.
6. Chia sẻ: viết `shareIntents.ts` và `ShareActions.tsx`. Intent riêng tư gồm link nhận; intent công khai (X) chỉ có link giới thiệu app.
7. Thêm chuỗi vào `en.ts`, thẻ OG vào `index.html`, cập nhật `README.md` và `AGENTS.md`.
8. Kiểm tra: `bun run check`, `bun test` (nếu có), thử đủ luồng trong preview ở 375px, giảm chuyển động và bàn phím.
9. Build bằng `vite.deploy.config.ts` và triển khai Netlify (chỉ khi người dùng yêu cầu).

### Done When
- [ ] Contract hiện `is_verified: true` và tab Contract trên explorer hiển thị mã nguồn.
- [ ] Mở một bao đã có người nhận trong "My envelopes" thấy đúng ví, số tiền và thời gian; bao lucky draw có huy hiệu "Luckiest".
- [ ] Danh sách claim vẫn chạy khi Blockscout lỗi (dự phòng RPC), không quét quá 9.999 block mỗi lần.
- [ ] Mã QR quét được bằng điện thoại và mở đúng màn Nhận lộc với mã đã điền.
- [ ] Thẻ ảnh PNG tải về hoặc chia sẻ được, chữ rõ, QR quét được.
- [ ] Nút Telegram, WhatsApp, Email, SMS gửi link nhận; nút X chỉ gửi link giới thiệu, không có mã. Giao diện có cảnh báo "ai có mã đều nhận được".
- [ ] Mọi chữ mới nằm trong `en.ts`, không có tiếng Việt trong giao diện.
- [ ] `bun run check` sạch, không đổi logic tạo, nhận, hoàn tiền.

## Ready to build?
