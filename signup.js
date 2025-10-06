import { auth } from './firebaseApp.js';
import { createUserWithEmailAndPassword, updateProfile } from 'https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js';

const passwordToggles = document.querySelectorAll('.toggle-password');

passwordToggles.forEach((button) => {
    const targetId = button.dataset.target;
    const input = document.getElementById(targetId);

    if (!input) return;

    button.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        input.focus();
    });
});

const form = document.getElementById('signup-form');
const emailInput = document.getElementById('signup-email');
const passwordInput = document.getElementById('signup-password');
const confirmInput = document.getElementById('signup-confirm');
const emailError = document.getElementById('signup-email-error');
const passwordError = document.getElementById('signup-password-error');
const confirmError = document.getElementById('signup-confirm-error');
const formError = document.getElementById('signup-error');

function resetErrors() {
    [emailError, passwordError, confirmError, formError].forEach((el) => {
        if (el) {
            el.textContent = '';
        }
    });
}

function validateEmail(value) {
    if (!value) {
        return 'Email is required.';
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(value)) {
        return 'Enter a valid email address.';
    }

    return '';
}

function validatePassword(value) {
    if (!value) {
        return 'Password is required.';
    }

    if (value.length < 6) {
        return 'Password must be at least 6 characters.';
    }

    return '';
}

function validateConfirmPassword(password, confirm) {
    if (!confirm) {
        return 'Please confirm your password.';
    }

    if (password !== confirm) {
        return 'Passwords do not match.';
    }

    return '';
}

function mapSignupError(code) {
    switch (code) {
        case 'auth/email-already-in-use':
            return 'This email is already registered.';
        case 'auth/invalid-email':
            return 'Enter a valid email address.';
        case 'auth/operation-not-allowed':
            return 'Email/password accounts are not enabled for this project.';
        case 'auth/weak-password':
            return 'Choose a stronger password (at least 6 characters).';
        default:
            return 'Unable to create account. Please try again.';
    }
}

if (form) {
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        resetErrors();

        const emailValue = emailInput.value.trim();
        const passwordValue = passwordInput.value.trim();
        const confirmValue = confirmInput.value.trim();

        const emailValidation = validateEmail(emailValue);
        const passwordValidation = validatePassword(passwordValue);
        const confirmValidation = validateConfirmPassword(passwordValue, confirmValue);

        emailError.textContent = emailValidation;
        passwordError.textContent = passwordValidation;
        confirmError.textContent = confirmValidation;

        if (emailValidation || passwordValidation || confirmValidation) {
            return;
        }

        const submitButton = form.querySelector('.signup-btn');
        const originalText = submitButton.textContent;
        submitButton.disabled = true;
        submitButton.textContent = 'Creating account...';

        try {
            const credential = await createUserWithEmailAndPassword(auth, emailValue, passwordValue);
            if (credential.user && !credential.user.displayName) {
                try {
                    const name = emailValue.split('@')[0];
                    await updateProfile(credential.user, { displayName: name });
                } catch (profileError) {
                    console.warn('Profile update skipped:', profileError);
                }
            }

            submitButton.textContent = 'Redirecting...';
            form.reset();
            window.location.href = 'index.html';
        } catch (error) {
            console.error('Signup failed:', error);
            if (formError) {
                formError.textContent = mapSignupError(error.code);
            }
            submitButton.disabled = false;
            submitButton.textContent = originalText;
        }
    });
}
