'use strict';

// Validate & login logic

const loginForm = document.getElementById('loginForm');
const loginError = document.getElementById('loginError');

/** Kiểm tra dữ liệu nhập phía client trước khi gửi yêu cầu. */
function validateLoginForm(username, password, examCode) {
  if (username.length < 3) return 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  if (password.length < 6) return 'Mật khẩu phải có ít nhất 6 ký tự.';
  if (examCode.length < 3) return 'Mã bài thi phải có ít nhất 3 ký tự.';
  return null;
}

/** Hiện thông báo lỗi trên form */
function showLoginError(message) {
  if (!loginError) return;
  loginError.textContent = message;
  loginError.classList.add('active');
}

function clearLoginError() {
  if (!loginError) return;
  loginError.textContent = '';
  loginError.classList.remove('active');
}

if (loginForm) {
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearLoginError();

    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    const examCode = document.getElementById('examCode').value.trim().toUpperCase();

    const error = validateLoginForm(username, password, examCode);
    if (error) return showLoginError(error);

    const submitBtn = loginForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Đang xác thực...';

    try {
      const data = await Api.post('/api/auth/login', { username, password, examCode });
      if (data.ok) {
        window.location.href = data.user.role === 'admin'
          ? `/admin.html`
          : `/exam.html?examId=${data.exam.id}`;
      }
    } catch (err) {
      showLoginError(err.message);
      submitBtn.disabled = false;
      submitBtn.textContent = 'Đăng nhập';
    }
  });
}

// Prefill exam code from query string if provided
document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  const examCode = params.get('code');
  const examCodeInput = document.getElementById('examCode');
  if (examCode && examCodeInput && !examCodeInput.value) {
    examCodeInput.value = examCode.toUpperCase();
  }
});
