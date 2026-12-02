# Đặc tả UX/UI — Web học tiếng Anh đàm phán

## Mục tiêu và phạm vi

Tên làm việc: **NegoLab**. Giao diện giúp sinh viên vào buổi luyện nói trong vài thao tác, hiểu ngay AI đang đóng vai ai, và chuyển những cụm diễn đạt vừa gặp thành bài ôn bằng thẻ. Sản phẩm hiện có hai chức năng: **Luyện nói** và **Từ vựng**. Dùng tiếng Việt cho hướng dẫn và phản hồi; hội thoại, cụm từ và câu mẫu bằng tiếng Anh. Tên và rubric có thể đổi khi người dùng cung cấp chuẩn môn học.

## Hệ thống giao diện

- **Bố cục:** thanh đầu trang có logo, hai mục `Luyện nói` và `Từ vựng`; không thêm mục điều hướng chưa có chức năng. Nội dung rộng tối đa khoảng 1200 px, khoảng trắng thoáng, khối chức năng rõ thứ bậc. Desktop có cột phụ cho tình huống hoặc tiến độ; dưới 768 px xếp một cột, nút thao tác chính rộng toàn hàng.
- **Cảm giác:** học thuật nhưng thân thiện; nền trắng ngà `#F7F8F5`, chữ xanh đậm `#17324D`, điểm nhấn ngọc `#087E76`, cam ấm `#E9A94F`. Thẻ trắng, đường viền nhẹ, bo góc 16–20 px. Dùng font hệ thống, không phụ thuộc tải font ngoài.
- **Thứ bậc:** tiêu đề trang lớn, mô tả một câu, hành động chính nổi bật. Mỗi phần có nhãn ngắn, chỉ dẫn cụ thể và phản hồi trực tiếp sau thao tác. Icon chỉ hỗ trợ, luôn có chữ.
- **Trạng thái chung:** mặc định, đang xử lý, thành công, lỗi và trống đều có nội dung văn bản; không dùng màu làm tín hiệu duy nhất. Focus viền rõ, chuyển động lật thẻ ngắn và tắt theo `prefers-reduced-motion`.

## 1. Luyện nói đàm phán

### Chọn tình huống

Thẻ tình huống hiển thị tên, mục tiêu, vai của sinh viên, vai của AI và độ khó. Ví dụ: thương lượng thời hạn dự án, giá dịch vụ, phân chia nhiệm vụ nhóm. Nút **Bắt đầu luyện nói** chỉ bật khi đã chọn tình huống. Có thể hiển thị gợi ý 1–2 mục tiêu cụ thể trước khi bắt đầu, nhưng không đưa sẵn toàn bộ đáp án.

### Trong buổi luyện

- Đầu màn hình: tên tình huống, vai AI, mục tiêu, trạng thái `Sẵn sàng / Đang nghe / AI đang trả lời`, nút **Kết thúc và nhận xét**.
- Vùng hội thoại: từng lượt có người nói, văn bản, thời gian tương đối; luôn hiển thị transcript của lời nói và câu trả lời AI để người học đọc lại.
- Thanh nhập dưới cùng: nút mic **Bắt đầu nói / Dừng ghi**, chỉ báo mic đang mở; ô nhập văn bản và nút **Gửi** là đường dự phòng khi trình duyệt không hỗ trợ nhận dạng giọng nói hoặc người dùng không cấp quyền. AI có nút bật/tắt đọc câu trả lời bằng giọng nói.
- Nói theo **từng lượt**: người học nói, xem transcript, gửi lượt, nhận câu trả lời của AI rồi nói tiếp. Không mô tả như hội thoại đồng thời nếu hạ tầng mới hỗ trợ theo lượt.
- Khi AI đang xử lý, khóa gửi trùng nhưng cho xem hội thoại. Nếu mạng lỗi, giữ nội dung lượt chưa gửi và cho thử lại. Khi chưa có lượt nói, nút nhận xét giải thích cần ít nhất một lượt để chấm.

### Nhận xét cuối buổi

Hiển thị tổng kết ngắn, điểm từng tiêu chí và bằng chứng trích từ lời người học. Bốn tiêu chí đã chốt: **rõ ý**, **ngữ pháp**, **cụm từ đàm phán**, **chiến lược**. Mỗi tiêu chí có `Điểm mạnh`, `Cần cải thiện`, `Cách nói hay hơn` bằng câu tiếng Anh cụ thể; tránh điểm số không giải thích. Không chấm phát âm khi hệ thống chỉ có transcript. Nút **Luyện lại tình huống** và **Đổi tình huống** kết thúc luồng.

## 2. Từ vựng, thẻ và quiz

### Chọn nguyên tắc

Danh sách nguyên tắc đàm phán hiển thị tên, mô tả một câu, số thẻ và tiến độ. Nhóm ban đầu có thể gồm `Chuẩn bị mục tiêu`, `Lắng nghe & làm rõ`, `Đưa đề nghị`, `Nhượng bộ`, `Chốt thỏa thuận`. Mỗi nhóm có nút **Ôn thẻ** và **Làm quiz**. Dùng tên nguyên tắc trong dữ liệu thẻ, không mã hóa cứng danh sách khi đã nhập bộ thẻ mới.

### Flashcard

Một thẻ lớn ở trung tâm: mặt trước là cụm tiếng Anh và tùy chọn câu ví dụ; mặt sau là nghĩa tiếng Việt, cách dùng và ví dụ. Nút **Lật thẻ**, **Chưa nhớ**, **Đã nhớ**, **Trước**, **Tiếp**; hiện `3/12` và tiến độ. Lật bằng click, Enter hoặc Space khi thẻ đang focus; các nút vẫn hoạt động khi tắt chuyển động. Khi hết thẻ, hiện tóm tắt số đã nhớ/chưa nhớ và đề xuất ôn tiếp.

### Quiz ngắn

5 câu hoặc toàn bộ số thẻ nếu nhóm có ít hơn 5: trắc nghiệm nghĩa/cụm từ và điền cụm vào ngữ cảnh. Hiện số câu, tiến độ, lựa chọn đã chọn và nút **Kiểm tra**. Sau mỗi câu, báo đúng/sai bằng chữ, đáp án đúng và giải thích ngắn. Cuối quiz hiển thị điểm, các câu cần ôn và nút làm lại. Không hiện câu hỏi nếu nhóm chưa đủ dữ liệu hợp lệ.

### Nhập bộ thẻ kiểu Quizlet

Nút **Đăng bộ thẻ** mở khu vực riêng cho giáo viên với mã đăng học liệu. Giáo viên chọn tệp CSV/TSV hoặc dán nội dung dạng từng dòng. Hướng dẫn mẫu ngay trong UI: `cụm_từ, nghĩa, ví_dụ`; tên bộ thẻ và nguyên tắc nhập ở hai ô riêng. Trước khi lưu, xem trước số thẻ, 3 dòng mẫu và lỗi theo dòng (thiếu cụm từ/nghĩa, định dạng sai, trùng). Nút **Đăng bộ thẻ** chỉ hoạt động khi dữ liệu hợp lệ và có mã giáo viên. Sau khi đăng, bộ thẻ được lưu ở máy chủ và hiển thị chung cho cả lớp; báo số thẻ thành công/bỏ qua. Không lưu mã giáo viên trong trình duyệt.

## Khả năng truy cập và kiểm tra giao diện

- Dùng `nav`, `main`, `section`, `form`, `button` đúng ngữ nghĩa; mỗi input có label; tab/điều hướng thể hiện trạng thái đang chọn bằng chữ hoặc `aria-current`.
- Transcript và phản hồi lỗi cập nhật qua `aria-live` phù hợp, tránh đọc lại cả hội thoại. Mic có trạng thái rõ cả bằng chữ. Bản chép lời luôn sẵn cho âm thanh AI.
- Độ tương phản văn bản và nút đạt WCAG AA; vùng bấm tối thiểu khoảng 44 px; không khóa thao tác chỉ vì người dùng không có mic.
- Kiểm tra ở 375 px, 768 px và desktop; đặc biệt thanh nhập, modal nhập thẻ, mặt sau flashcard và bảng nhận xét. Không cuộn ngang ngoài ý muốn.

## Ranh giới triển khai

Frontend có thể làm bằng HTML/CSS/JS thuần: hai view theo tab, các component thẻ/hội thoại/quiz và biểu mẫu đăng học liệu. Chức năng AI cần endpoint máy chủ giữ API key, nên UI chỉ nhận trạng thái và dữ liệu phản hồi từ endpoint; không đặt khóa Google AI Studio trong JavaScript trình duyệt. Bộ thẻ do giáo viên đăng bằng mã, lưu chung trên máy chủ cho cả lớp; bộ thẻ mẫu nhỏ chỉ để thử luồng, không giả làm nội dung chính thức.
