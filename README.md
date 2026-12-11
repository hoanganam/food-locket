# Food Locket — Web App trên GitHub Pages + Firebase Firestore

Web app phong cách Locket chạy 100% tĩnh trên GitHub Pages:
- Chạm mở thẳng camera điện thoại chụp món ăn / quán
- Nhập tên quán, địa chỉ và chọn **Quận**. Nút **📍 Vị trí** ghim tọa độ GPS. Gợi ý khi gõ tên quán lấy từ bài đã có trong nhóm
- Tự nén ảnh (~50–100 KB) lưu trực tiếp vào **Cloud Firestore** (gói **Spark miễn phí không cần thẻ tín dụng**, không cần bật Firebase Storage)
- Hiển thị **Feed mới nhất** realtime (`onSnapshot`) và bảng **Chia theo Quận**

## Cài đặt Firebase Firestore miễn phí (chỉ làm 1 lần)

1. Mở [Firebase Console](https://console.firebase.google.com/) → **Create a project**.
2. Vào **Build → Firestore Database → Create database** → chọn **Start in test mode** (hoặc dán nội dung file `firestore.rules` vào mục **Rules**).
3. Vào **Project Settings → General → Your apps → Web (`</>`)** để lấy `firebaseConfig`.
4. Điền `firebaseConfig` vào `firebase-config.js` rồi commit/push lên GitHub (hoặc dán trực tiếp vào nút **Cài Firebase** trên giao diện web để lấy link `#cfg=...` chia sẻ ngay cho bạn bè).
