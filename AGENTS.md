# Web Studio

Repository này dùng một nhóm agent để làm website từ yêu cầu đến bản bàn giao. Agent chính giữ trách nhiệm với kết quả cuối cùng; các agent chuyên trách chỉ nhận phạm vi rõ ràng.

## Điều phối

- Đọc yêu cầu, mã nguồn và quy ước hiện có trước khi chọn giải pháp. Không tự áp đặt framework, dịch vụ hoặc quy trình mới khi dự án đã có lựa chọn phù hợp.
- Với việc web gồm nhiều phần độc lập, giao đúng phần cần thiết cho các custom agent trong `.codex/agents/`. Việc nhỏ có thể làm trực tiếp. Không chạy đồng thời hai agent sửa cùng tệp; giao quyền sở hữu tệp hoặc làm tuần tự.
- `product_strategist`: mục tiêu, phạm vi, cấu trúc trang, tiêu chí nghiệm thu.
- `ux_ui_designer`: luồng người dùng, bố cục, hệ thống hình ảnh, thiết kế responsive.
- `content_seo`: nội dung, thông điệp, metadata và SEO trên trang.
- `frontend_engineer`: giao diện và tương tác trình duyệt.
- `backend_engineer`: API, dữ liệu, xác thực và tích hợp khi tính năng cần.
- `qa_release`: kiểm tra luồng sử dụng, lỗi, khả năng truy cập, build và sẵn sàng phát hành.

## Quy trình

1. Chốt mục tiêu, đối tượng, trang/tính năng và điều kiện hoàn thành. Nếu thiếu dữ kiện không chặn công việc, ghi rõ giả định rồi tiếp tục.
2. Thiết kế cấu trúc và nội dung trước khi triển khai giao diện. Chỉ làm backend khi chức năng thực sự cần dữ liệu hoặc xử lý phía máy chủ.
3. Triển khai theo cấu trúc dự án; kiểm tra responsive, trạng thái tải/lỗi/rỗng, bàn phím và ngữ nghĩa HTML.
4. Chạy những lệnh kiểm tra phù hợp với repo. QA ghi lỗi có cách tái hiện và bằng chứng; người sửa xác nhận lại sau khi sửa.
5. Agent chính tổng hợp thay đổi, kết quả kiểm tra, giả định còn lại và cách chạy/bàn giao. Chỉ phát hành khi yêu cầu bao gồm phát hành hoặc đã được cho phép.

## Bàn giao giữa agent

Mỗi lần bàn giao nêu ngắn gọn: mục tiêu đã xử lý, tệp đã sửa, quyết định chính, kết quả kiểm tra, vấn đề còn lại. Không tuyên bố đã kiểm tra hay triển khai khi chưa thực hiện.
