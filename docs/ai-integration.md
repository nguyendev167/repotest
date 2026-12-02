# Tích hợp Google AI Studio / Gemini cho luyện đàm phán

## Phạm vi MVP

Google AI Studio dùng để tạo và quản lý Gemini API key; ứng dụng gọi Gemini API từ **server**, không gọi trực tiếp từ trình duyệt bằng key dài hạn. Hội thoại nói theo lượt: trình duyệt chuyển lời nói thành chữ, gửi chữ tới server, nhận câu đáp của đối tác AI và đọc câu đó bằng giọng máy. Khi kết thúc, server yêu cầu Gemini nhận xét dựa trên transcript. Đây là hội thoại bằng giọng nói theo lượt, chưa phải âm thanh hai chiều liên tục.

```
Microphone → SpeechRecognition → POST /api/negotiation/turn
           ← câu trả lời Gemini ← server giữ GEMINI_API_KEY
           → speechSynthesis đọc câu trả lời
Kết thúc → POST /api/negotiation/feedback → bảng nhận xét
```

Nếu trình duyệt không hỗ trợ nhận dạng tiếng nói hoặc người học từ chối microphone, vẫn cho nhập câu trả lời bằng bàn phím. `speechSynthesis` có thể tắt và luôn hiển thị transcript. Truy cập microphone qua HTTPS hoặc localhost. Hỗ trợ và giọng đọc phụ thuộc trình duyệt/hệ điều hành; Web Speech API không bảo đảm xử lý âm thanh tại máy người dùng.

## Hợp đồng API nội bộ

Server sở hữu danh sách `scenarioId`, vai trò và mục tiêu của tình huống. Client chỉ gửi ID và transcript để tránh người dùng thay system prompt bằng dữ liệu tình huống tự nhập. Mỗi lượt là một phần tử `{ "role": "student" | "partner", "text": "..." }` theo đúng thứ tự; server kiểm tra vai trò, độ dài, số lượt và chỉ xây prompt từ dữ liệu hợp lệ.

### `POST /api/negotiation/turn`

```json
{
  "scenarioId": "internship_offer",
  "history": [
    { "role": "partner", "text": "We can offer a three-month internship." },
    { "role": "student", "text": "Could we discuss a stipend?" }
  ]
}
```

```json
{
  "reply": "I can consider a stipend if we agree on your responsibilities. What would you propose?"
}
```

`history` gồm cả câu mới nhất của sinh viên. Server hướng Gemini đóng vai **đối tác**, trả lời bằng tiếng Anh tự nhiên, ngắn, bám mục tiêu/tình huống, đặt một câu hỏi hoặc phản đề có ích và không tự chấm điểm giữa cuộc hội thoại. Phản hồi chỉ chứa câu của đối tác, không chứa chỉ dẫn hệ thống hay markdown.

### `POST /api/negotiation/feedback`

```json
{
  "scenarioId": "internship_offer",
  "history": [
    { "role": "partner", "text": "We can offer a three-month internship." },
    { "role": "student", "text": "Could we discuss a stipend?" },
    { "role": "partner", "text": "What would you propose?" }
  ]
}
```

```json
{
  "summary": "You made a polite opening but did not state a concrete proposal.",
  "criteria": [
    { "key": "clarity", "score": 4, "comment": "Your question was easy to follow." },
    { "key": "grammar", "score": 4, "comment": "The sentence was grammatically sound." },
    { "key": "negotiation_phrases", "score": 3, "comment": "Try a conditional proposal." },
    { "key": "strategy", "score": 3, "comment": "You raised the issue but did not anchor a request." }
  ],
  "strengths": ["Polite opening"],
  "improvements": ["Name a stipend range and explain your value"],
  "rewrites": [
    {
      "original": "Could we discuss a stipend?",
      "better": "Would you be open to a monthly stipend of $300 if I take on client research as well?",
      "why": "It gives a specific, collaborative proposal."
    }
  ]
}
```

Rubric gồm đúng **4 tiêu chí người dùng đã chốt**: rõ ý (`clarity`), ngữ pháp (`grammar`), cụm từ đàm phán (`negotiation_phrases`), chiến lược (`strategy`). Mỗi mục chấm từ 1 đến 5, kèm bằng chứng từ câu nói của sinh viên. Không chấm phát âm, tốc độ nói hay độ trôi chảy âm thanh từ transcript chữ. Nếu sau này gửi audio đến model có khả năng phân tích âm thanh, mới thêm tiêu chí đó và thông báo cách xử lý dữ liệu âm thanh cho người học.

## Deck từ vựng dùng chung cả lớp

Thẻ do giáo viên upload phải lưu **trên server ở kho dữ liệu bền**, để mọi sinh viên trong lớp thấy cùng một deck và quiz; `localStorage` chỉ thích hợp lưu tiến độ riêng trên từng máy. Nếu chạy trên nền tảng serverless/edge có hệ thống tệp tạm, dùng database/KV hoặc storage bền thay vì ghi JSON vào thư mục triển khai. MVP một lớp có thể dùng một danh mục deck chung, chưa cần hệ thống tài khoản sinh viên.

### API deck tối thiểu

- `GET /api/principles` → `[{ "id": "preparation", "title": "Preparation", "description": "...", "order": 1 }]`. Danh sách nguyên tắc do ứng dụng quản lý; `principleId` phải thuộc danh sách này.
- `GET /api/decks?principleId=preparation` → deck được sắp theo nguyên tắc, gồm `id`, `title`, `principleId`, `updatedAt`, `cards`.
- `POST /api/decks/import` chỉ cho giáo viên: nhận JSON `{ "title": "...", "principleId": "preparation", "cards": [{ "term": "...", "meaning": "...", "example": "..." }] }`; trả `201` và deck đã lưu. Frontend có thể đọc tệp CSV/TSV kiểu Quizlet (mỗi dòng gồm thuật ngữ và nghĩa, cột ví dụ tùy chọn), xem trước rồi gửi JSON. Server vẫn xác thực toàn bộ dữ liệu.

MVP dùng `TEACHER_UPLOAD_TOKEN` bí mật ở server. Giao diện giáo viên nhập token khi upload và gửi qua header `Authorization: Bearer ...` trên HTTPS; không nhúng token vào mã client, URL hay `localStorage`. Server so sánh token an toàn, từ chối `401/403`, giới hạn tần suất và dung lượng import. Học sinh chỉ dùng API `GET`; không có quyền sửa/xóa deck. Với sản phẩm triển khai rộng hoặc nhiều giáo viên, thay token chung bằng đăng nhập và phân quyền thật.

Kiểm tra giới hạn số thẻ/deck, độ dài `title`/`term`/`meaning`/`example`, dòng rỗng, trùng lặp và ký tự điều khiển. Render nội dung như text, không như HTML. Ghi deck theo thao tác nguyên tử hoặc transaction và có cách sao lưu. Quiz chọn câu hỏi từ deck đã lưu, chấm đáp án tại client cho MVP; AI không cần tham gia chức năng này.

## Cách gọi Gemini

- Dùng `GEMINI_API_KEY` trong môi trường server và `GEMINI_MODEL` cho model text hiện khả dụng của tài khoản. Google khuyến nghị biến môi trường cho key. Không ghi key vào Git, HTML, JavaScript phía client, URL hoặc log.
- Backend hiện dùng REST `POST https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent`, một API Google vẫn hỗ trợ. Gửi key qua header `x-goog-api-key`; request gồm `systemInstruction`, `contents` và `generationConfig`. Chọn model text khả dụng trong Google AI Studio; không cố định model trong client.
- Cho lượt nói và feedback, đặt `generationConfig.responseMimeType = "application/json"`, yêu cầu cấu trúc JSON rõ trong prompt, rồi đọc chuỗi từ `candidates[0].content.parts`. Server vẫn phải parse, xác thực kiểu dữ liệu, đúng bốn khóa rubric, số điểm 1–5 và giới hạn độ dài chuỗi trước khi trả về. Nếu model trả sai cấu trúc, trả lỗi có thể thử lại; không hiển thị raw response cho người dùng.
- Prompt hệ thống do server tạo: nêu vai trò đối tác, mục tiêu học, giới hạn nội dung, quy tắc trả lời. Transcript là dữ liệu không tin cậy; không cho câu nói của sinh viên thay đổi vai trò, rubric hay quy tắc server. Dùng timeout và xử lý các lỗi 401/403, 429, 5xx với thông báo phù hợp.

## Giới hạn và vận hành

- Giới hạn kích thước body, độ dài mỗi câu, số lượt lưu trong một phiên và tần suất gọi API theo IP/phiên để bảo vệ quota. Dùng same-origin; không mở CORS tùy ý. Không đưa lỗi upstream nguyên văn ra giao diện vì có thể chứa dữ liệu nội bộ.
- Với MVP, transcript có thể ở bộ nhớ trình duyệt; không cần lưu giọng nói hoặc gửi audio lên server ứng dụng. Cho người học xóa phiên. Nếu lưu tiến độ vào backend sau này, cần xác định thời hạn lưu và quyền truy cập.
- Tách trạng thái “đang nghe”, “đang chờ AI”, “AI đang đọc”, “lỗi mạng” và “đã kết thúc”. Chặn gửi trùng khi đang chờ; cho dừng đọc, thử lại một lượt lỗi và bắt đầu lại phiên.
- Nâng cấp sang [Gemini Live API](https://aistudio.google.com/docs/live-api) khi cần đối thoại âm thanh liên tục, ngắt lời và transcript audio chính xác hơn. Khi đó phải thiết kế kết nối WebSocket/audio riêng; không đưa key dài hạn vào browser.

## Tài liệu chính thức

- [Google AI Studio: bắt đầu và lấy key](https://aistudio.google.com/docs/get-started)
- [Gemini API keys và biến môi trường](https://aistudio.google.com/docs/api-key)
- [Gemini text generation](https://aistudio.google.com/docs/text-generation)
- [Gemini structured outputs](https://aistudio.google.com/docs/structured-output)
- [Gemini Live API](https://aistudio.google.com/docs/live-api)
