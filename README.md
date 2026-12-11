# Food Locket — Web App trên GitHub Pages + Firebase Firestore

Web app phong cách Locket chạy 100% tĩnh trên GitHub Pages:
- Chạm mở thẳng camera điện thoại chụp món ăn / quán
- Nhập tên quán, địa chỉ (hỗ trợ nút **📍 Vị trí** tự điền từ GPS) & chọn **Quận**
- Tự nén ảnh (~50–100 KB) lưu trực tiếp vào **Cloud Firestore** (gói **Spark miễn phí không cần thẻ tín dụng**, không cần bật Firebase Storage)
- Hiển thị **Feed mới nhất** realtime (`onSnapshot`) và bảng **Chia theo Quận**

## Cài đặt Firebase Firestore miễn phí (chỉ làm 1 lần)

1. Mở [Firebase Console](https://console.firebase.google.com/) → **Create a project**.
2. Vào **Build → Firestore Database → Create database** → chọn **Start in test mode** (hoặc dán nội dung file `firestore.rules` vào mục **Rules**).
3. Vào **Project Settings → General → Your apps → Web (`</>`)** để lấy `firebaseConfig`.
4. Điền `firebaseConfig` vào `firebase-config.js` rồi commit/push lên GitHub (hoặc dán trực tiếp vào nút **Cài Firebase** trên giao diện web để lấy link `#cfg=...` chia sẻ ngay cho bạn bè).

## Gợi ý quán quanh đây

Bảng tin xoay một gợi ý mỗi ngày từ danh sách tĩnh trên GitHub Pages. Trong **Hôm nay ăn gì?**, mục **Quán của nhóm** dùng các bài đã tải. Mục **Khám phá quanh đây** tìm trong bán kính 3 km từ vị trí bạn chọn hoặc tâm khu vực và mở rộng đến 8 km khi cần. App dùng vị trí trong trình duyệt để tính khoảng cách và dùng chung một lượt tải danh sách cho cả hai màn hình.

[Dữ liệu danh sách quán](data/restaurants-tphcm.json) lấy từ [bản trích OpenStreetMap Việt Nam của Geofabrik](https://download.geofabrik.de/asia/vietnam.html). © OpenStreetMap contributors. Danh sách dẫn xuất được cấp phép theo [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Mỗi bản chụp có ngày nguồn trong tệp. Khi cập nhật, tải tệp `vietnam-latest.osm.pbf` từ Geofabrik và chạy:

```sh
python3 -m pip install osmium
python3 scripts/export-restaurants.py vietnam-latest.osm.pbf data/restaurants-tphcm.json
```
