# AI Web Studio cho Codex

Bộ sáu custom agent trong `.codex/agents/` hỗ trợ làm website. `AGENTS.md` điều phối công việc và tiêu chuẩn bàn giao. Các agent là vai trò trong Codex, không phải sáu dịch vụ chạy nền.

| Agent | Việc chính |
| --- | --- |
| `product_strategist` | Brief, sitemap, phạm vi, tiêu chí nghiệm thu |
| `ux_ui_designer` | UX, bố cục, visual system, responsive |
| `content_seo` | Copy, metadata, SEO trên trang |
| `frontend_engineer` | Giao diện và tương tác |
| `backend_engineer` | API, dữ liệu, xác thực nếu cần |
| `qa_release` | Kiểm thử và kiểm tra phát hành |

Mở repo này bằng Codex, rồi mô tả website muốn làm. Ví dụ:

> Hãy dùng web studio tạo website giới thiệu quán cà phê. Có trang chủ, menu và liên hệ. Phong cách ấm, tối ưu điện thoại. Dùng stack hiện có; nếu repo trống, chọn stack đơn giản. Giao các phần độc lập cho agent phù hợp, kiểm tra build và trải nghiệm trước khi bàn giao.

Chỉ gọi những vai trò cần cho yêu cầu. Agent chính tổng hợp kết quả; backend không cần tham gia nếu website thuần tĩnh.
