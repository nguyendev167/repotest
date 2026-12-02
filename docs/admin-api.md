# Trang quản trị và bài giảng — hợp đồng API

Bản này bổ sung cho `ai-integration.md`. Backend (`web/server.mjs`) và frontend (`web/public/`) cùng theo đúng hợp đồng dưới đây.

## Phạm vi

- **Bài giảng (mới):** giáo viên đăng bài giảng gồm tiêu đề, nguyên tắc (tùy chọn), tóm tắt, nội dung văn bản, tệp đính kèm (PDF, slide, Word, ảnh, âm thanh, video) và liên kết video ngoài (tùy chọn). Sinh viên xem danh sách và chi tiết.
- **Trang quản trị `/admin`:** đăng nhập bằng mã quản trị; quản lý bài giảng (tạo, sửa, xóa), bộ thẻ (nhập CSV/TSV, xóa bộ đã đăng) và tình huống luyện nói (tạo, sửa, xóa tình huống do giáo viên thêm).
- Bộ thẻ và tình huống mẫu trong mã/seed chỉ đọc; chỉ dữ liệu giáo viên tạo mới xóa/sửa được.
- Form đăng bộ thẻ chuyển từ trang sinh viên sang `/admin`.

## Xác thực: tài khoản + mật khẩu

- Tài khoản lưu ở `DATA_DIR/users.json`: `{ id, username, passwordHash, role: "admin" | "teacher", createdAt }`. Mật khẩu băm bằng `crypto.scrypt` với salt ngẫu nhiên riêng từng tài khoản (lưu dạng `scrypt$N$r$p$salt$hash`), so sánh bằng `timingSafeEqual`. Không bao giờ trả `passwordHash` ra API.
- Tài khoản đầu tiên: khi `users.json` chưa có ai và có `ADMIN_USERNAME` + `ADMIN_PASSWORD` trong môi trường, server tạo tài khoản `admin` lúc khởi động. Không có tài khoản nào và không có biến → API đăng nhập trả `503` "Chưa có tài khoản quản trị".
- `username`: 3–32 ký tự `[a-z0-9._-]`, không phân biệt hoa thường. `password`: 8–128 ký tự.
- `POST /api/auth/login` `{ username, password }` → `200 { user: { id, username, role } }` và đặt cookie phiên `negolab_session` (`HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`, thêm `Secure` khi request là HTTPS hoặc `x-forwarded-proto: https`). Sai → `401` "Sai tên đăng nhập hoặc mật khẩu" (không tiết lộ cái nào sai). Giới hạn 5 lần sai/phút theo IP + username.
- Phiên: token ngẫu nhiên 32 byte, server giữ trong bộ nhớ (map hash(token) → userId, hết hạn 8 giờ). Khởi động lại server thì đăng nhập lại.
- `POST /api/auth/logout` → `204`, xóa phiên + cookie. `GET /api/auth/me` → `200 { user }` hoặc `401`.
- `POST /api/auth/password` `{ currentPassword, newPassword }` → `204` (đổi mật khẩu của chính mình, hủy các phiên khác). Sai mật khẩu hiện tại → `400` (không phải 401, để không bị hiểu là mất phiên); quá 5 lần/phút → `429`.
- Mọi API `/api/admin/*` yêu cầu cookie phiên hợp lệ → thiếu/hết hạn `401`. Chống CSRF: request ghi phải có `Sec-Fetch-Site` là `same-origin`/`none` hoặc `Origin` trùng host; ngược lại `403`.
- Quản lý tài khoản (chỉ role `admin`, `teacher` → `403`): `GET /api/admin/users`, `POST /api/admin/users` `{ username, password, role }` → `201`, `DELETE /api/admin/users/:id` → `204` (không tự xóa mình, không xóa admin cuối cùng → `400`).
- Tương thích cũ: `POST /api/decks/import` với `Authorization: Bearer TEACHER_UPLOAD_TOKEN` vẫn chạy nếu biến đó được đặt. Trang admin không dùng token nữa.
- Trình duyệt không lưu mật khẩu/token vào localStorage/sessionStorage; chỉ có cookie HttpOnly do server đặt.

## Bài giảng

Đối tượng:

```json
{
  "id": "uuid",
  "title": "Mở đầu cuộc đàm phán",
  "principleId": "respect-people",
  "summary": "Tóm tắt ≤ 400 ký tự",
  "content": "Nội dung văn bản thuần, ≤ 20000 ký tự, xuống dòng giữ nguyên",
  "videoUrl": "https://www.youtube.com/watch?v=...",
  "attachments": [
    { "id": "uuid", "name": "slide-buoi-1.pdf", "mime": "application/pdf", "size": 123456, "url": "/uploads/uuid.pdf" }
  ],
  "createdAt": "ISO",
  "updatedAt": "ISO"
}
```

- `principleId`: `null` hoặc id thuộc `/api/principles`. `videoUrl`: `""` hoặc URL `https:`. `title` 1–120, `summary` 0–400, `content` 0–20000, tối đa 10 tệp.
- `GET /api/lessons?principleId=` → mảng bài giảng (mới nhất trước), không có `content` (nhẹ hơn).
- `GET /api/lessons/:id` → bài giảng đầy đủ; không có → `404`.
- `POST /api/admin/lessons` body `{ title, principleId, summary, content, videoUrl, attachmentIds: ["uuid"] }` → `201` bài giảng.
- `PUT /api/admin/lessons/:id` cùng body → `200` bài giảng. Tệp bỏ khỏi `attachmentIds` bị xóa khỏi đĩa.
- `DELETE /api/admin/lessons/:id` → `204`, xóa luôn tệp đính kèm.

## Tệp đính kèm

- `POST /api/admin/uploads` — body là **nội dung tệp thô** (không multipart). Xác thực bằng cookie phiên (và kiểm tra CSRF như mọi request ghi). Header: `Content-Type` (MIME của tệp), `X-File-Name` (tên gốc, mã hóa `encodeURIComponent`). Giới hạn 50 MB (`413`), tệp rỗng `400`.
- Gắn tệp vào bài giảng: tệp không tồn tại → `400`; tệp đã thuộc bài giảng khác → `409`.
- Định dạng cho phép (theo đuôi tệp, server tự đặt MIME, không tin `Content-Type` client): `pdf, pptx, ppt, docx, doc, xlsx, png, jpg, jpeg, webp, gif, mp3, m4a, wav, ogg, mp4, webm`. Khác → `415`.
- Trả `201 { id, name, mime, size, url }`. Tệp chưa gắn vào bài giảng nào sau 24 giờ có thể bị dọn.
- `GET /uploads/<id>.<ext>` phục vụ tệp với MIME đúng, `X-Content-Type-Options: nosniff`, hỗ trợ `Range` cho âm thanh/video. Office (`ppt, pptx, doc, docx, xlsx`) trả `Content-Disposition: attachment`. Không bao giờ phục vụ HTML/SVG/JS từ `/uploads`.

## Bộ thẻ

- Như cũ: `GET /api/decks`, `POST /api/decks/import` (giữ để tương thích), thêm bí danh `POST /api/admin/decks`.
- Mỗi deck trả thêm `"source": "seed" | "uploaded"` và `"cardCount"`.
- `DELETE /api/admin/decks/:id` → `204`; deck seed → `403`; không có → `404`.

## Tình huống luyện nói

- `GET /api/scenarios` → tình huống mẫu + tình huống giáo viên thêm, mỗi cái có `source: "builtin" | "custom"` và thêm trường `level` (`"B1" | "B2" | "C1"`, mặc định `"B1"`).
- `POST /api/admin/scenarios` body `{ title (1–120), summary (1–400), studentRole (1–120), partnerRole (1–120), goal (1–400), level }` → `201`.
- `PUT /api/admin/scenarios/:id` → `200`; `DELETE /api/admin/scenarios/:id` → `204`. Tình huống mẫu → `403`.
- `/api/negotiation/*` chấp nhận cả id tình huống custom.

## Lưu trữ

`DATA_DIR` (mặc định `web/data`): `decks.json`, `lessons.json`, `scenarios.json`, thư mục `uploads/`. Ghi nguyên tử (tệp tạm + rename) qua hàng đợi ghi. Trên nền tảng có ổ đĩa tạm, phải gắn volume bền cho `DATA_DIR`.

## Trang

- `/` — ứng dụng sinh viên: Từ vựng, Luyện nói, Bài giảng.
- `/admin` — phục vụ `public/admin.html`.
