import { auth } from './firebaseApp.js';
import { signInWithEmailAndPassword } from 'https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js';

const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const togglePasswordButton = document.querySelector('.toggle-password');
const errorEl = document.getElementById('login-error');

if (togglePasswordButton && passwordInput) {
    togglePasswordButton.addEventListener('click', () => {
        const isPassword = passwordInput.type === 'password';
        passwordInput.type = isPassword ? 'text' : 'password';
        togglePasswordButton.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
        passwordInput.focus();
    });
}

function mapAuthError(code) {
    switch (code) {
        case 'auth/invalid-email':
            return 'Enter a valid email address.';
        case 'auth/user-disabled':
            return 'This account has been disabled.';
        case 'auth/user-not-found':
        case 'auth/wrong-password':
            return 'Incorrect email or password.';
        case 'auth/too-many-requests':
            return 'Too many attempts. Please try again later.';
        default:
            return 'Unable to sign in. Please try again.';
    }
}

const loginForm = document.getElementById('login-form');
if (loginForm) {
    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (errorEl) {
            errorEl.textContent = '';
        }

        const button = loginForm.querySelector('.login-btn');
        if (!button) return;

        const emailValue = emailInput?.value.trim() ?? '';
        const passwordValue = passwordInput?.value ?? '';

        if (!emailValue || !passwordValue) {
            if (errorEl) {
                errorEl.textContent = 'Email and password are required.';
            }
            return;
        }

        const originalText = button.textContent;
        button.disabled = true;
        button.textContent = 'Signing in...';

        try {
            const credential = await signInWithEmailAndPassword(auth, emailValue, passwordValue);
            button.textContent = 'Redirecting...';
            loginForm.reset();
            const user = credential.user;
            if (user?.email) {
                const profile = {
                    email: user.email,
                    uid: user.uid,
                    lastLogin: new Date().toISOString(),
                    source: 'login'
                };
                localStorage.setItem('safeswipeCurrentUser', JSON.stringify(profile));
            }
            window.location.href = 'index.html';
        } catch (error) {
            console.error('Login failed:', error);
            if (errorEl) {
                errorEl.textContent = mapAuthError(error.code);
            }
            button.disabled = false;
            button.textContent = originalText;
        }
    });
}
