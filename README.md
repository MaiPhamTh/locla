# Lộc Lá

Lộc Lá là dapp gửi lì xì USDC trên Arc Testnet: bạn nạp USDC vào một bao lì xì, nhận một mã, rồi gửi mã (hoặc link) cho người thân để họ nhận lộc.

Built with [Arc Studio](https://studio.arc.io)

## Tính năng

- Gói lộc: chọn số tiền, số suất, cách chia (chia đều hoặc may mắn), hạn dùng và lời chúc.
- Nhận lộc: nhập mã hoặc mở link để nhận USDC vào ví.
- Tủ lộc: xem các bao đã gói, sao chép lại mã, hoàn tiền phần chưa ai nhận sau khi hết hạn, và xem lộc đã nhận.

- Ngôn ngữ: tiếng Việt (mặc định) và tiếng Anh, đổi bằng nút VI / EN ở đầu trang. Lựa chọn được nhớ trên thiết bị.

## Tech stack

- React 18, Vite, TypeScript, Tailwind CSS
- wagmi, viem, ConnectKit
- Solidity 0.8.28 và Foundry (contract trong `contracts/LocLa.sol`)
- Mạng: Arc Testnet, token USDC

## Development

Yêu cầu: Bun, Foundry.

```bash
bun install
bun run dev
```

Các lệnh khác:

```bash
bun run check            # lint và typecheck
bun run contracts:build  # biên dịch contract
bun run contracts:test   # chạy test contract
```

### Biến môi trường

- `VITE_LOCLA_ADDRESS`: địa chỉ contract Lộc Lá đã triển khai trên Arc Testnet (giá trị công khai).
- `VITE_LOCLA_DEPLOY_TX`: mã giao dịch triển khai contract (tùy chọn, dùng để tham chiếu).
- `RPC_PROXY_BASE_URL`, `RPC_PROXY_TOKEN`, `RPC_PROXY_CHAINS`: do Arc Studio cung cấp, tùy chọn khi chạy ngoài Arc Studio.

## Lưu ý

Ứng dụng chỉ chạy trên testnet. Người nhận cần một ít USDC testnet trong ví để trả phí giao dịch. Ai có mã đều nhận được lộc, nên chỉ gửi mã cho người bạn muốn tặng.
