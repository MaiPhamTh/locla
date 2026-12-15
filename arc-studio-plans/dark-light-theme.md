## Implementation Plan: Kismet Light and Dark Themes

### Summary
Thêm lựa chọn giao diện Light, Dark và System cho Kismet bằng token màu ngữ nghĩa, có lưu lựa chọn, không chớp sáng khi tải, đồng bộ với ConnectKit và toast, giữ QR và ảnh chia sẻ cố định.

### Architecture
- Blockchain, contract, ví: không đổi.
- Token: biến CSS `R G B` trong `src/index.css` cho `:root` (sáng) và `[data-theme='dark']`. `tailwind.config.js` ánh xạ sang `rgb(var(--x) / <alpha-value>)` và bật `darkMode: ['selector', '[data-theme="dark"]']` cho vài trường hợp đặc biệt như bóng đổ. Màu thương hiệu cố định (`lixi`, `gold`, `jade`, `peach`) giữ nguyên cho nút, phong bì và các mảng màu.
- Quy tắc dùng màu: chữ và nền trên trang hoặc thẻ dùng token ngữ nghĩa (page, surface, surface-muted, surface-strong, fg, fg-muted, accent-text, success-text, success-soft, warn-soft, danger-soft). Chữ nằm trên giấy vàng của phong bì dùng màu cố định.
- Trạng thái giao diện: `ThemeProvider` giữ `preference` (`system` | `light` | `dark`) và `resolved` (`light` | `dark`), nghe `matchMedia('(prefers-color-scheme: dark)')`, ghi `data-theme` lên `<html>`. Lựa chọn lưu trong `localStorage` khóa `locla:theme`.
- Không chớp sáng: script nhỏ trong `<head>` đặt `data-theme` trước khi vẽ. `color-scheme` và `theme-color` theo từng chế độ.
- Bên thứ ba: `ThemedProviders` bọc `ConnectKitProvider mode={resolved}` và `Toaster theme={resolved}`.
- Cố định theo thiết kế: `QrCode` (tối trên trắng, vì máy quét), `EnvelopeArt`, `envelopeCard.ts` (ảnh chia sẻ luôn một kiểu).
- Bảng màu tối ấm, làm dịu và không đảo ngược: page `#1B0E12`, surface `#2A171C`, surface-muted `#381F26`, surface-strong `#4A2A32`, fg `#FCEFE6`, fg-muted `#D9BDB8`, accent-text `#FF9AA2`, success-text `#6FE0CB`, success-soft `#12403A`, warn-soft `#43361A`, danger-soft `#4A2027`. Nút đỏ chính giữ `#E0313B` với chữ trắng.
- Tương phản: test tự động đọc trực tiếp các biến trong `index.css`, yêu cầu chữ thường >= 4.5:1 và thành phần giao diện >= 3:1 ở cả hai chế độ.
- Chữ mới: vào `src/i18n/en.ts`, chỉ tiếng Anh.

### Files to Create/Modify
1. `tailwind.config.js` (sửa): bật dark selector, đổi màu ngữ nghĩa sang biến CSS, giữ màu thương hiệu cố định, bóng đổ qua biến.
2. `src/index.css` (sửa): biến sáng và tối, `color-scheme`, nền trang với quầng sáng theo chế độ, màu vùng chọn và focus theo chế độ.
3. `index.html` (sửa): script đặt `data-theme` trước khi vẽ, hai thẻ `theme-color`.
4. `src/theme/theme-context.ts` (mới): context và hook `useTheme`.
5. `src/theme/ThemeProvider.tsx` (mới): đọc và lưu lựa chọn, theo dõi hệ điều hành, đặt `data-theme` và `theme-color`.
6. `src/theme/ThemedProviders.tsx` (mới): `ConnectKitProvider` với `mode` và `Toaster` với `theme`.
7. `src/components/ThemeSwitch.tsx` (mới): bộ chọn 3 trạng thái dạng radiogroup (Sun, Moon, Monitor), mục tiêu bấm >= 44px, có nhãn truy cập.
8. `src/main.tsx` (sửa tối thiểu, giữ nguyên chỉnh sửa của người dùng): thay `ConnectKitProvider` và `Toaster` bằng `ThemedProviders`.
9. `src/components/ui.tsx`, `App.tsx`, `Header.tsx`, `ClaimEnvelope.tsx`, `ClaimsList.tsx`, `CodeCard.tsx`, `CreateEnvelope.tsx`, `MyEnvelopes.tsx`, `ShareActions.tsx` (sửa): đổi lớp màu cũ sang token ngữ nghĩa (`bg-white` -> `bg-surface`, `text-ink` -> `text-fg`, `text-jade-700` -> `text-success`...). Gắn `ThemeSwitch` vào hàng dưới tiêu đề cạnh số dư.
10. `src/i18n/en.ts` (sửa): chữ cho bộ chọn (Theme, System, Light, Dark và nhãn truy cập).
11. `tests/theme-contrast.test.ts` (mới): kiểm tra các cặp màu quan trọng ở cả hai chế độ.
12. `README.md`, `AGENTS.md` (sửa): ghi quy tắc "không dùng màu thô, dùng token ngữ nghĩa", cách thêm chế độ.

### Build Sequence
1. Định nghĩa token trong `index.css` và `tailwind.config.js`, giữ giao diện sáng giống hệt hiện tại. Kiểm tra bằng cách so sánh các trang ở chế độ sáng, không đổi gì nhìn thấy được.
2. Chuyển hàng loạt các lớp màu cũ sang token ngữ nghĩa trong 9 file component. Loại trừ `EnvelopeArt`, `QrCode`, `envelopeCard.ts` và các chỗ chữ nằm trên giấy vàng. Rà lại bằng tay các chỗ `ink`, `lixi-700`, `jade-700` dùng làm nền hoặc nằm trên màu cố định.
3. Viết `ThemeProvider`, `theme-context`, `ThemedProviders`, script trước khi vẽ trong `index.html`, và nối vào `main.tsx`.
4. Viết `ThemeSwitch`, gắn vào header, thêm chữ vào `en.ts`.
5. Định nghĩa bảng màu tối, thêm test tương phản, chỉnh màu cho đến khi qua.
6. Kiểm tra trực quan cả hai chế độ ở 375px trên cả ba tab và các trạng thái: tạo bao thành công, danh sách claim, thẻ mã QR, nút chia sẻ, thông báo lỗi và toast, hộp thoại kết nối ví, bảng "sai mạng". Kiểm tra QR vẫn quét được ở chế độ tối.
7. Chạy `bun run check` và `bun run test`, cập nhật tài liệu, build và triển khai Netlify (chỉ khi người dùng yêu cầu).

### Done When
- [ ] Bộ chọn System, Light, Dark hiện ở header, dùng được bằng bàn phím, và nhớ lựa chọn sau khi tải lại.
- [ ] Mặc định theo hệ điều hành và tự đổi khi hệ điều hành đổi (khi đang chọn System).
- [ ] Tải lại trang ở chế độ tối không chớp nền sáng.
- [ ] Mọi cặp chữ và nền ở cả hai chế độ đạt >= 4.5:1 (chữ) và >= 3:1 (thành phần giao diện), có test tự động.
- [ ] Hộp thoại ConnectKit và toast đổi theo chế độ.
- [ ] QR luôn tối trên nền trắng và quét được; ảnh chia sẻ và phong bì giữ nguyên thiết kế ở cả hai chế độ.
- [ ] Không còn `bg-white` hay mã hex màu thô trong component (trừ phần cố định có chủ đích).
- [ ] Mọi chữ mới nằm trong `en.ts`; `bun run check` và `bun run test` sạch; logic tạo, nhận, hoàn tiền không đổi.

## Ready to build?
