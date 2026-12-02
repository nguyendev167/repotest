# Brief sản phẩm: học tiếng Anh qua đàm phán

## Mục tiêu và người dùng

Website giúp sinh viên luyện dùng tiếng Anh trong tình huống đàm phán, rồi ôn các cụm diễn đạt theo nguyên tắc. Bản đầu gồm đúng hai chức năng: luyện nói với đối tác AI và học từ vựng bằng thẻ/quiz.

- **Sinh viên:** chọn tình huống, thực hành nói, xem phản hồi, ôn cụm diễn đạt.
- **Giáo viên/người quản lý học liệu:** tải bộ thẻ lên kho dùng chung để cả lớp học, theo thao tác quen thuộc kiểu Quizlet.

Không cần tài khoản, thanh toán, bảng xếp hạng hay quản trị lớp học trong phạm vi hiện tại.

## 1. Luyện nói đàm phán

**Luồng chính:** chọn tình huống → xem bối cảnh/vai trò/mục tiêu → bật micro và nói theo lượt → AI đáp lại trong vai đối tác → tiếp tục hoặc kết thúc → xem nhận xét và câu diễn đạt gợi ý.

- Có một số tình huống mẫu, mỗi tình huống nêu rõ vai của sinh viên, đối tác AI, điều cần đạt và bối cảnh. AI giữ vai đối tác trong cuộc hội thoại, không biến mỗi lượt thành bài giảng.
- Sinh viên điều khiển thời điểm nói; giao diện cho biết trạng thái nghe, đang xử lý và đang phát câu đáp. Hiển thị bản chép lời để sinh viên kiểm tra. Có nhập văn bản dự phòng khi thiết bị/trình duyệt không hỗ trợ micro.
- AI trả lời bằng tiếng Anh phù hợp với tình huống, duy trì mạch thương lượng và không tự thay sinh viên quyết định. Nếu tạo giọng nói được, phát câu đáp cho sinh viên nghe; văn bản đáp luôn có sẵn.
- Khi kết thúc, AI nhận xét dựa trên các lượt đã ghi nhận: điểm mạnh, điểm cần cải thiện, ví dụ câu của sinh viên và cách diễn đạt tự nhiên/hữu ích hơn. Không nhận xét một tiêu chí nếu không có bằng chứng từ hội thoại.

### Rubric của bản đầu

Dùng thang **1–5** cho bốn tiêu chí đã chốt cho bản đầu: **độ rõ ý**, **ngữ pháp**, **cụm từ đàm phán**, **chiến lược thương lượng** (đề xuất, nhượng bộ, phản hồi và chốt thỏa thuận). Mỗi điểm cần lý do ngắn và một ví dụ cụ thể từ hội thoại. Không chấm phát âm chỉ từ bản chép lời; muốn chấm phát âm đáng tin cậy cần đầu vào âm thanh và phương pháp đánh giá riêng.

### Tiêu chí nghiệm thu

1. Sinh viên chọn được tình huống và thấy bối cảnh trước khi bắt đầu.
2. Sau ít nhất một lượt sinh viên nói hoặc nhập, hội thoại hiển thị cả lời sinh viên và câu đáp của AI; không mất lượt khi có lỗi mạng, và có thông báo để thử lại.
3. Sinh viên có thể kết thúc buổi luyện; báo cáo nêu đủ bốn tiêu chí, lý do, ít nhất một câu diễn đạt thay thế khi hội thoại có dữ liệu phù hợp.
4. Nếu micro hoặc phát âm thanh không hoạt động, sinh viên vẫn có thể luyện qua văn bản và đọc câu đáp; giao diện không tuyên bố đã nghe/chấm phát âm khi chỉ có văn bản.
5. Khóa API của Google AI Studio không xuất hiện trong mã hoặc yêu cầu gửi từ trình duyệt.

## 2. Thẻ ghi nhớ và quiz cụm diễn đạt

**Luồng giáo viên:** mở khu vực quản lý học liệu → xác thực quyền tải lên → nhập CSV/TSV và xem trước → xác nhận đăng bộ thẻ → bộ thẻ xuất hiện trong kho dùng chung.

**Luồng sinh viên:** chọn nguyên tắc đàm phán → chọn bộ thẻ của lớp → lật thẻ để ôn → làm quiz ngắn → xem đáp án và kết quả. Sinh viên chỉ đọc và làm bài, không cần quyền tải lên.

- Mỗi thẻ có **cụm tiếng Anh**, **nghĩa hoặc cách dùng tiếng Việt**, **ví dụ trong đàm phán** và **nguyên tắc**. Các nguyên tắc ví dụ: chuẩn bị mục tiêu, hỏi và lắng nghe, đề xuất, nhượng bộ, chốt thỏa thuận. Tên nguyên tắc thực tế có thể lấy từ học liệu giáo viên.
- Giáo viên nhập bộ thẻ qua tệp CSV/TSV với mẫu cột rõ ràng. Giao diện xem trước, báo dòng lỗi và chỉ đăng các thẻ hợp lệ; không cần kết nối tới tài khoản Quizlet.
- Sinh viên lật thẻ, đi tới/lùi thẻ và thấy tiến độ. Quiz ngắn lấy câu hỏi từ bộ thẻ đã chọn, trộn lựa chọn, báo đúng/sai và giải thích bằng nội dung thẻ. Nếu bộ quá ít thẻ để tạo lựa chọn hợp lệ, giao diện nêu rõ lý do.
- Bộ thẻ đã đăng được lưu bền vững phía máy chủ và đọc được trên các thiết bị khác nhau. Chỉ giáo viên có quyền tải lên/chỉnh sửa; sinh viên xem bộ thẻ đã công bố. Bản đầu dùng một mã/quyền quản lý học liệu do máy chủ kiểm tra, chưa cần hệ thống tài khoản đầy đủ; không lưu mã đó vào bộ nhớ trình duyệt lâu dài.

### Tiêu chí nghiệm thu

1. Bộ thẻ mẫu hiển thị theo nguyên tắc; sinh viên lọc/chọn được và lật thẻ bằng chuột hoặc bàn phím.
2. Giáo viên có quyền tải lên nhập tệp hợp lệ, xem trước và đăng bộ thẻ có tên, nguyên tắc và số thẻ đúng. Thiếu quyền hoặc tệp sai định dạng/thiếu cột/dòng hỏng phải được báo cụ thể, không làm mất bộ đã có.
3. Sau khi đăng và tải lại trang, sinh viên trên trình duyệt hoặc thiết bị khác thấy cùng bộ thẻ mà không cần tệp gốc; sinh viên không thể tải lên bằng quyền đọc.
4. Quiz dùng các thẻ trong bộ đã chọn, chấm điểm đúng, hiển thị đáp án và cho làm lại.

## 3. Bài giảng và trang quản trị (bổ sung 02/12/2026)

Giao diện chuyển sang theme tối, bố cục theo kiểu trang học từ vựng dạng lưới bộ thẻ (tham khảo bố cục, không dùng thương hiệu hay hình ảnh của bên khác). Hợp đồng API chi tiết: `docs/admin-api.md`.

- **Sinh viên:** thêm mục **Bài giảng**: lọc theo nguyên tắc, đọc nội dung, xem video, mở PDF/ảnh/âm thanh, tải slide/Word.
- **Giáo viên (`/admin`):** đăng nhập bằng mã quản trị; tạo/sửa/xóa bài giảng kèm tệp; nhập/xóa bộ thẻ (chuyển từ trang sinh viên sang); tạo/sửa/xóa tình huống luyện nói.

### Tiêu chí nghiệm thu

1. Không có mã đúng thì không gọi được API ghi nào (401); mã không lưu trong bộ nhớ trình duyệt.
2. Giáo viên đăng bài giảng có tệp PDF và ảnh; sinh viên ở trình duyệt khác thấy bài, mở được tệp. Xóa bài giảng thì tệp cũng bị xóa.
3. Tệp sai định dạng hoặc vượt 50 MB bị từ chối với thông báo rõ ràng.
4. Bộ thẻ và tình huống giáo viên thêm xuất hiện ở trang sinh viên; tình huống mới luyện nói được với AI. Nội dung mẫu không bị xóa nhầm.

## Giả định và dữ liệu cần bổ sung

- Giao diện tiếng Việt; phần hội thoại và cụm cần luyện bằng tiếng Anh. Mức ngôn ngữ mặc định khoảng B1–B2, có thể chỉnh sau.
- Kết nối Google AI Studio bằng Gemini API qua phía máy chủ. Chủ dự án cung cấp API key qua biến môi trường; không đưa key vào repo.
- Bốn tiêu chí trên đã được chốt cho bản đầu. Chủ dự án cung cấp tình huống và bộ thẻ thật khi sẵn có; nội dung mẫu chỉ để chạy thử.
- Bộ thẻ dùng chung cả lớp là yêu cầu của bản đầu. Cần kho lưu trữ bền vững phía máy chủ và mã quản lý học liệu do chủ dự án thiết lập; không dùng localStorage làm nguồn dữ liệu chung.
