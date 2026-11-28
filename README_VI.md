# RallyVision 0.4.0 - TrackNetV3 Shuttle Tracking

RallyVision 0.4 bỏ bộ dò đốm sáng theo ngưỡng và bỏ hoàn toàn thanh giới hạn vùng quét. Nút phân tích chính sử dụng **TrackNetV3 + InpaintNet** thông qua một Python backend chạy trên chính máy tính của bạn.

## Vì sao đổi thuật toán?

Cầu lông là vật thể rất nhỏ, chuyển động nhanh và có thể bị nhòe. Chỉ so sánh độ sáng giữa hai frame dễ bắt nhầm đèn, áo sáng màu, phản chiếu sân hoặc đường kẻ. TrackNetV3 là mạng deep learning thiết kế cho bài toán định vị cầu lông qua chuỗi frame. Nó dùng heatmap để dự đoán vị trí cầu; InpaintNet hỗ trợ khôi phục các đoạn quỹ đạo bị mất hoặc bị che khuất.

Mã nguồn và checkpoint tham chiếu:

- Repository chính thức: https://github.com/qaz812345/TrackNetV3
- Bài báo: https://doi.org/10.1145/3595916.3626370
- Checkpoint: https://drive.google.com/file/d/1CfzE87a0f6LhBp0kniSl1-89zaLCZ8cA/view

**Lưu ý:** kết quả benchmark trong bài báo là trên tập kiểm thử của nhóm nghiên cứu, không đảm bảo cùng độ chính xác với mọi góc quay hoặc camera sân phong trào. Với video của bạn, cần thử nghiệm thực tế; nếu camera, ánh sáng và góc nhìn khác dữ liệu huấn luyện nhiều, có thể phải gán nhãn và fine-tune.

## Cài đặt lần đầu trên Windows

### 1. Chuẩn bị

Cài:

- Git for Windows.
- Python 3.8.x (môi trường được repo gốc khuyến nghị là Python 3.8.7 và PyTorch 1.10.0).

### 2. Cài backend và tải model

Giải nén RallyVision, mở thư mục bằng VS Code, sau đó nhấp đúp:

`setup_tracknet_windows.bat`

Script sẽ tạo virtual environment, clone repository TrackNetV3 và cài các thư viện theo `requirements.txt` của repo. Script thử tải checkpoint từ Google Drive. Nếu tải tự động thất bại, tải file ZIP tại link checkpoint ở trên, giải nén và đặt đúng hai file:

```text
RallyVision/
  TrackNetV3/
    ckpts/
      TrackNet_best.pt
      InpaintNet_best.pt
```

Không đổi tên hai file checkpoint.

> PyTorch 1.10.0 và các gói cũ có thể không cài được trên mọi phiên bản Python/Windows hiện tại. Hãy dùng Python 3.8.x như môi trường được repo gốc khuyến nghị. Nếu pip báo lỗi, cần điều chỉnh phiên bản PyTorch/CUDA phù hợp với máy; đừng bỏ qua lỗi cài đặt.

### 3. Khởi động AI backend

Nhấp đúp:

`run_tracknet_server.bat`

Giữ cửa sổ terminal này mở. Backend sẽ chạy tại `http://127.0.0.1:8000`.

Mở trình duyệt và kiểm tra `http://127.0.0.1:8000/health`. Khi cài đúng, trường `ready` sẽ là `true`.

### 4. Mở giao diện web

Mở `index.html` bằng VS Code → chuột phải → **Open with Live Server**.

Hoặc mở terminal thứ hai trong thư mục RallyVision rồi chạy:

```bat
py -m http.server 5500
```

Mở `http://127.0.0.1:5500`.

## Cách sử dụng

1. Tải video MP4/MOV/AVI/MKV/WEBM lên giao diện.
2. Nhấn **PHÂN TÍCH BẰNG TRACKNETV3**. Trình duyệt gửi video tới `localhost`; backend chạy mô hình trên máy tính.
3. Chờ quá trình phân tích hoàn tất. Video được phân tích toàn bộ trước, chưa phải tracking realtime.
4. Nhấn Play để xem lại video cùng quỹ đạo được phủ lên từng thời điểm.
5. Hiệu chuẩn và xuất CSV khi cần.

Với video dài, backend tự chuyển sang chế độ iterable để giảm việc nạp toàn bộ frame vào RAM. GPU NVIDIA được PyTorch nhận diện sẽ giúp tăng tốc; nếu không có GPU tương thích, mô hình có thể chạy CPU nhưng chậm hơn nhiều.

## Những gì có trong 0.4.0

- Bỏ hoàn toàn giới hạn vùng tracking; mô hình phân tích toàn khung hình, vì cầu có thể bay cao.
- Bỏ thuật toán heuristic chỉ chọn đốm sáng từ JavaScript.
- Dùng TrackNetV3 dự đoán heatmap vị trí cầu qua chuỗi frame.
- Dùng InpaintNet sửa các khoảng quỹ đạo mất dấu khi có checkpoint tương ứng.
- Hiển thị quỹ đạo theo thời gian, thống kê tốc độ ước tính, hiệu chuẩn và xuất CSV.
- Giữ công cụ đánh dấu thủ công để sửa những frame mô hình chưa chính xác.

## Giới hạn quan trọng về tốc độ

TrackNetV3 trả về vị trí 2D của cầu trong ảnh. RallyVision tính tốc độ từ độ dịch chuyển giữa các frame. Để đổi pixel sang mét, cần hiệu chuẩn; một hệ số mét/pixel duy nhất chỉ là xấp xỉ vì phối cảnh làm tỉ lệ thay đổi theo chiều sâu. Cầu còn bay trong không gian 3D nên một camera đơn không thể khôi phục vận tốc 3D chính xác chỉ bằng một phép hiệu chuẩn phẳng. Muốn đo tốc độ tuyệt đối đáng tin cậy hơn cần hiệu chuẩn camera/hình học nâng cao, hoặc camera thứ hai/radar.

Video chỉ được gửi tới API `127.0.0.1` chạy cục bộ. `server.py` không chuyển video lên dịch vụ cloud.
