# Kế Hoạch Thiết Kế & Triển Khai (Bản Đã Chốt) — Nhánh `feat/match-points-spectator`

> [!IMPORTANT]
> **Bảo toàn bản ổn định đang chạy online:** Nhánh `main` (commit `8f56eba`), thư mục worktree `card-game-stable` (cổng `5000`) và bản deploy Render **hoàn toàn không đụng tới**. Toàn bộ code & test diễn ra độc lập trên nhánh `feat/match-points-spectator` (cổng dev `5174` / backend `3001`).

---

## 1. Các hạng mục đã dựng sẵn trên nhánh `feat/match-points-spectator` (Build Exit 0)

1. **Chơi tính điểm trận (thay tiền ảo `100.000 đ`):**
   - Mốc điểm mục tiêu: `3 / 5 / 10 / 20 điểm` hoặc `∞ Tự do`.
   - Bài Chủ 2v2: thắng thường `+1đ`, thắng tuyệt đối Nhất + Nhì `+2đ`, hòa `0đ`. Bài Chủ 1v1: `+1đ`. TLMN / Sâm / Phỏm tính điểm theo thứ hạng ván.
   - Đạt mốc → màn hình **Vô Địch Trận** + bảng tổng kết + nút **Chơi trận mới (Reset điểm)**.
2. **Chế độ Khán giả (Xem bàn chơi):**
   - Vào xem phòng bất kỳ; tự động vào chế độ **Khán giả** khi phòng đang đánh (`playing`) hoặc đủ `4/4` người.
   - Mặc định ẩn bài để công bằng; chủ bàn có công tắc **Mở bài khán giả**.
   - Hỗ trợ chat, micro thoại, **Ngồi vào bàn** khi có ghế trống và **Chuyển sang Xem** khi bàn đang chờ.

---

## 2. Luật Bài Chủ Đã Chốt 100%

### 2.1. Chọn hướng đầu ván & Thứ tự vòng đánh cố định

- Khi bắt đầu ván (2v2), người tấn đầu chọn **Tấn Trái** (`direction = -1`, thuận kim đồng hồ trên bàn) hoặc **Tấn Phải** (`direction = +1`, ngược kim đồng hồ trên bàn). Nút chọn sẽ hiển thị rõ **tên người bị tấn ở bên Trái / bên Phải** để không bao giờ nhầm hướng.
- Chọn xong **cố định luôn vòng đánh cả ván** (`(seat + direction + 4) % 4`):
  - **Đỡ thành công (`resolveDefenseSuccess`):** Người vừa đỡ (`defIdx`) trở thành người tấn vòng kế tiếp, tấn người ngồi tiếp theo theo đúng chiều vòng (`nextDefender = nextActiveSeat(defIdx, dir)`).
  - **Ôm bài (`resolveTakingFinish`):** Người vừa ôm mất lượt tấn; vòng đánh **tiến 1 bước bỏ qua người vừa ôm** (`nextAttacker = nextActiveSeat(defIdx, dir)`, `nextDefender = nextActiveSeat(nextAttacker, dir)`).
  - Mỏ neo vòng `attackerSeatIndex` **không bao giờ bị ghi đè** khi đồng đội đánh phụ → **không bao giờ xảy ra lỗi 1 người tấn 2 lần liên tiếp sau khi đối phương ôm bài**.

---

### 2.2. Đồng đội tấn nhau (Quy trình 3 bước: Hỏi → Đồng ý / Từ chối → Tấn hoặc Đổi ý)

**Điều kiện kích hoạt:** Đang ở giai đoạn 4 người (`2v2`, chưa ai về nhất), 2 đối thủ đã bấm **Kết thúc lượt** (không còn tấn nữa), người đỡ `A` còn bài trên tay, và đồng đội `D` của `A` **có ít nhất 1 lá trùng cấp với các lá đang có trên bàn**.

```mermaid
flowchart TD
    S0["2 đối thủ đều bấm Kết thúc lượt (A đã đỡ hết)"] --> S1{"D có lá trùng cấp trên bàn & A còn bài?"}
    S1 -- "Không" --> END_CLEAN["Kết thúc đợt bình thường (Dọn bàn · Bốc bù Nọc · A tấn vòng sau)"]
    S1 -- "Có" --> S2["Bước 1 (can-ask) cho D: [Hỏi tấn đồng đội] hoặc [Kết thúc đợt]"]
    S2 -- "D bấm Kết thúc đợt" --> END_CLEAN
    S2 -- "D bấm Hỏi tấn đồng đội (chưa lộ lá nào)" --> S3["Bước 2 (asking) hỏi A: D muốn tấn bạn · [Đồng ý] / [Từ chối]"]
    S3 -- "A bấm Từ chối (hoặc hết giờ)" --> END_CLEAN
    S3 -- "A bấm Đồng ý" --> S4["Bước 3 (approved) cho D: Chọn lá trùng cấp & bấm [Tấn đồng đội] HOẶC đổi ý bấm [Thôi · Kết thúc đợt]"]
    S4 -- "D đổi ý bấm Kết thúc đợt" --> END_CLEAN
    S4 -- "D ném bài tấn đồng đội (nhãn Xả bài)" --> S5["A BẮT BUỘC PHẢI ĐỠ · Không đỡ được thì ÔM BÀI"]
    S5 -- "A đỡ được hết" --> S6["MỞ LẠI lượt tấn cho 2 đối thủ (gồm cả cấp lá A vừa đỡ!)"]
    S5 -- "A không đỡ được -> Ôm bài" --> S7["Vào pha Ôm bài (taking) như bình thường"]
```

**Chi tiết quan trọng:**
1. **Không lộ bài khi hỏi:** Ở Bước 1 → Bước 2, `D` chỉ bấm nút hỏi *"Tôi muốn tấn bạn"* chứ không chọn hay lộ bất kỳ lá bài nào.
2. **Quyền từ chối & quyền đổi ý:**
   - `A` bấm **Từ chối** (hoặc hết giờ lượt) → đợt kết thúc ngay, **không mở lại lượt đối thủ**.
   - `A` bấm **Đồng ý**, nhưng `D` suy nghĩ lại không muốn tấn nữa → `D` bấm **Thôi · Kết thúc đợt** → đợt kết thúc sạch sẽ, **không mở lại lượt đối thủ**.
3. **Bắt buộc đỡ hoặc ôm khi đã bị tấn:** Ngay khi `D` thực sự ra lá tấn `A`, `A` bắt buộc phải đỡ bằng bài trên tay; nếu không đỡ nổi thì phải bấm **Ôm bài** (và vào pha gửi ôm `taking` bình thường).
4. **Mở lại lượt đối thủ:** Nếu `A` đỡ xong lá của `D`, lượt tấn của 2 đối thủ được mở lại (`attackersDone.clear()`) với toàn bộ các cấp hiện có trên bàn (kể cả cấp mới của lá `A` vừa lấy ra đỡ `D`).
5. **Chế độ Bot:** Bot `D` và Bot `A` đều tự xử lý thông minh cả 3 bước `can-ask → asking → approved`.

---

### 2.3. Chế độ Vòng 3 người độc lập (khi có 1 người về nhất)

- Ngay khi Nọc hết và có 1 người chơi đánh/đỡ hết bài về nhất (và đồng đội người đó chọn **Đánh tiếp** thay vì Đầu hàng Hòa):
  - **Không phân biệt đồng đội hay đối thủ nữa** trong suốt quá trình đánh — 3 người còn lại đánh **xoay vòng độc lập** (`1` người tấn `1` người kế tiếp theo chiều vòng đã chọn từ đầu ván).
  - Tắt hoàn toàn: 2 đánh 1 (co-attacker), chuyển lượt cho đồng đội (`pass-attack`), và hỏi tấn đồng đội (`ally-feed`).
  - Trong pha gửi ôm (`taking`), Bot cũng coi nhau độc lập (không nương tay như đồng đội nữa).
  - Trên bàn chơi, nhãn ghế đổi sang **`Độc lập`** (giữ nhãn `Về #1` / `Về #2` cho người đã hết bài) và banner hiển thị **`Vòng 3 người (Độc lập)`** (hoặc **`Vòng cuối (2 người)`** nếu còn 2 người cuối).
  - **Kết quả thắng/hòa của ván** vẫn theo luật gốc: đồng đội của người về nhất không về cuối thì đội đó thắng (`+2đ` nếu Nhất + Nhì, `+1đ` nếu về Ba), nếu về cuối hoặc đầu hàng thì tính Hòa (`0đ`).

---

## 3. Các file sẽ cập nhật ngay khi triển khai

| Thành phần | File | Thay đổi chính |
| --- | --- | --- |
| **Types** | `src/types/multiplayer.ts` | Thêm `BaiChuAllyFeedStage = 'can-ask' \| 'asking' \| 'approved'` và `allyFeedStage?: BaiChuAllyFeedStage \| null` vào `BaiChuClientState`. |
| **Server Bài Chủ** | `server/baiChuHandler.ts` | Thêm `allyFeedStage` vào `ServerBaiChuState`; thêm `handleBaiChuAllyAsk` và `handleBaiChuAllyRespond`; khóa `handleBaiChuAttack` cho ally feed chỉ chạy ở `'approved'`; cho phép `handleBaiChuDoneAttack` ở cả `'can-ask'` và `'approved'` (đổi ý); cập nhật `getActiveBaiChuTurnSeat`, timeout (hết giờ tự Từ chối / Kết thúc đợt), Bot 3 bước, và sửa `isMate = isFourPlayerTeamPhase(room) && ...` trong Bot pile-on 3 người độc lập. |
| **Room & Socket** | `server/roomManager.ts`, `server/index.ts` | Bổ sung wrapper `baiChuAllyAsk`, `baiChuAllyRespond` và 2 sự kiện Socket.IO `baichu:ally-ask`, `baichu:ally-respond`. |
| **Solo với Bot** | `src/engine/useSoloBaiChu.ts` | Đồng bộ đầy đủ `allyFeedStage`, `askAllyFeed`, `respondAllyFeed`, Bot 3 bước và luật 3 người độc lập. |
| **Giao diện** | `src/components/BaiChuCenter.tsx`, `src/components/OnlineRoomTable.tsx`, `src/components/SoloDemoTable.tsx` | Hiện tên đối thủ trên nút `Tấn Trái / Tấn Phải`; hiện hộp thoại **[Đồng ý] / [Từ chối]** ở giữa bàn ở bước `'asking'`; hiện nút **[Hỏi tấn đồng đội] + [Kết thúc đợt]** ở `'can-ask'`, và **[Tấn đồng đội] + [Thôi · Kết thúc đợt]** ở `'approved'`; đổi nhãn ghế sang **`Độc lập`** khi vào vòng 3 người. |

---

## 4. Kế hoạch kiểm thử sau khi code xong

1. **Biên dịch sạch:** `npm run build` và `npx tsc -p tsconfig.server.json --noEmit` đều đạt exit code `0`.
2. **Kiểm thử tự động Socket.IO (Kịch bản A–G trên backend dev `:3001`):**
   - **A & B:** Khán giả tự động vào xem, ẩn/mở bài, Ngồi vào bàn / Chuyển sang Xem.
   - **C:** Điểm trận đạt mốc → Vô Địch Trận → Reset điểm.
   - **D:** Thứ tự vòng Bài Chủ theo hướng Trái/Phải cố định cả khi đỡ lẫn khi ôm (không tấn 2 lần liên tiếp) + Vòng 3 người độc lập sau khi 1 người về nhất.
   - **E:** Hỏi tấn đồng đội → `Từ chối` → đóng đợt sạch, không mở lại lượt đối thủ.
   - **F:** Hỏi tấn đồng đội → `Đồng ý` → `D` đổi ý bấm `Kết thúc đợt` → đóng đợt sạch, không mở lại lượt đối thủ.
   - **G:** Hỏi tấn đồng đội → `Đồng ý` → `D` ném bài tấn `A` → kiểm chứng cả nhánh `A` đỡ được (mở lại lượt 2 đối thủ) lẫn nhánh `A` không đỡ được phải Ôm bài.
3. **Kiểm thử trình duyệt thực tế (`http://localhost:5174/`):** Desktop (`1440×900`) & Mobile màn hình ngang (`844×390`), 0 lỗi console/runtime.
4. **Git:** Chỉ commit & push lên nhánh `feat/match-points-spectator` (xác nhận `main` & cổng `5000` không đổi).
