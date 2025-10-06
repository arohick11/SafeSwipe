import { db, auth } from './firebaseApp.js';
import { updateSlidingWindow } from './slidingWindow.js';
import {
    collection,
    addDoc,
    serverTimestamp,
    query,
    orderBy,
    getDocs
} from 'https://www.gstatic.com/firebasejs/10.13.1/firebase-firestore.js';
import { onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/10.13.1/firebase-auth.js';

const CURRENT_USER_KEY = 'safeswipeCurrentUser';
const SEED_FLAG_KEY = 'safeswipeSeededTransactions';

function initTabs() {
    const tabs = document.querySelectorAll('.tab');
    const panels = document.querySelectorAll('.panel');

    tabs.forEach((tab) => {
        tab.addEventListener('click', () => {
            const targetId = tab.dataset.target;

            tabs.forEach((btn) => {
                const isActive = btn === tab;
                btn.classList.toggle('active', isActive);
                btn.setAttribute('aria-selected', String(isActive));
            });

            panels.forEach((panel) => {
                const isTarget = panel.id === `panel-${targetId}`;
                panel.classList.toggle('active', isTarget);
                panel.toggleAttribute('hidden', !isTarget);
            });
        });
    });
}

function getFormData(form) {
    const formData = new FormData(form);
    const rawAmount = parseFloat(formData.get('transactionAmount'));
    const cardNumberFull = (formData.get('cardNumberFull') || '').replace(/\s+/g, '').trim();
    const cardLast4Input = (formData.get('cardLast4') || '').trim();

    return {
        cardNumberFull,
        cardLast4: cardLast4Input || cardNumberFull.slice(-4),
        transactionAmount: Number.isFinite(rawAmount) ? rawAmount : 0,
        merchantName: (formData.get('merchantName') || '').trim(),
        merchantCategory: formData.get('merchantCategory') || '',
        location: (formData.get('location') || '').trim(),
        ipAddress: (formData.get('ipAddress') || '').trim(),
        onlineTransaction: Boolean(formData.get('onlineTransaction'))
    };
}
function computeRisk(entry) {
    let score = 0;

    if (entry.transactionAmount > 500) {
        score += 30;
    }

    if (entry.onlineTransaction && !entry.ipAddress) {
        score += 40;
    }

    if (!entry.location) {
        score += 10;
    }

    if (!entry.cardLast4 || entry.cardLast4.length < 4) {
        score += 10;
    }

    const flagged = score >= 50;
    return { score, flagged };
}

function maskCardNumber(cardNumber = '', fallbackLast4 = '') {
    const clean = (cardNumber || '').replace(/[^\d]/g, '');
    const last4 = (fallbackLast4 || '').toString().slice(-4) || clean.slice(-4);
    if (!last4) {
        return '••••';
    }
    return `•••• ${last4.padStart(4, '•')}`;
}

function formatCurrency(value) {
    if (!Number.isFinite(value)) return '₹0.00';
    try {
        return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);
    } catch (error) {
        return `₹${value.toFixed(2)}`;
    }
}

function formatDate(timestamp) {
    if (!timestamp) return 'Pending';
    try {
        const date = typeof timestamp.toDate === 'function' ? timestamp.toDate() : new Date(timestamp);
        if (Number.isNaN(date.getTime())) return 'Pending';
        return date.toLocaleString('en-IN', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
    } catch (error) {
        return 'Pending';
    }
}

function renderTransaction(data) {
    const row = document.createElement('div');
    row.className = 'transactions-row';
    row.setAttribute('role', 'row');

    if (data.flagged) {
        row.classList.add('transactions-row--flagged');
        row.dataset.flagged = 'true';
    }

    const windowStats = updateSlidingWindow(data);
    row.dataset.windowStats = JSON.stringify(windowStats);

    row.dataset.transaction = JSON.stringify({
        cardNumberFull: data.cardNumberFull,
        cardLast4: data.cardLast4,
        transactionAmount: data.transactionAmount,
        merchantName: data.merchantName,
        merchantCategory: data.merchantCategory,
        location: data.location,
        createdAt: data.createdAt,
        riskScore: data.riskScore,
        flagged: data.flagged,
        onlineTransaction: data.onlineTransaction,
        ipAddress: data.ipAddress
    }, (key, value) => {
        if (typeof value === 'function') {
            return undefined;
        }
        return value;
    });

    const cardCell = document.createElement('span');
    cardCell.className = 'card-mask';
    cardCell.setAttribute('role', 'cell');
    cardCell.textContent = maskCardNumber(data.cardNumberFull, data.cardLast4);

    const amountCell = document.createElement('span');
    amountCell.className = 'transactions-amount';
    amountCell.setAttribute('role', 'cell');
    amountCell.textContent = formatCurrency(Number(data.transactionAmount) || 0);

    const merchantCell = document.createElement('div');
    merchantCell.className = 'transactions-row__merchant';
    merchantCell.setAttribute('role', 'cell');
    const merchantName = document.createElement('span');
    merchantName.textContent = data.merchantName || '—';
    const merchantCategory = document.createElement('span');
    merchantCategory.textContent = (data.merchantCategory || 'general').toLowerCase();
    merchantCell.append(merchantName, merchantCategory);

    const locationCell = document.createElement('span');
    locationCell.className = 'transactions-location';
    locationCell.setAttribute('role', 'cell');
    locationCell.textContent = data.location || '—';

    const dateCell = document.createElement('span');
    dateCell.className = 'transactions-date';
    dateCell.setAttribute('role', 'cell');
    dateCell.textContent = formatDate(data.createdAt);

    const statusCell = document.createElement('span');
    statusCell.className = `transactions-status ${data.flagged ? 'transactions-status--flagged' : 'transactions-status--clean'}`;
    statusCell.setAttribute('role', 'cell');

    const statusIcon = document.createElement('span');
    statusIcon.className = 'transactions-status__icon';
    statusIcon.setAttribute('aria-hidden', 'true');

    const statusText = document.createElement('span');
    const baseLabel = data.flagged ? 'Flagged' : 'Clean';
    const scoreLabel = data.riskScore != null ? ` · Score ${data.riskScore}` : '';
    statusText.textContent = `${baseLabel}${scoreLabel}`;

    statusCell.append(statusIcon, statusText);

    row.append(cardCell, amountCell, merchantCell, locationCell, dateCell, statusCell);

    return row;
}

function setEmptyState(element, show, message) {
    if (!element) return;
    if (typeof message === 'string') {
        element.textContent = message;
    }
    element.toggleAttribute('hidden', !show);
}

function hydrateDetailDrawer(transaction) {
    const drawer = document.getElementById('transaction-detail');
    if (!drawer) return;

    const merchantEl = document.getElementById('detail-merchant');
    const amountEl = document.getElementById('detail-amount');
    const dateEl = document.getElementById('detail-date');
    const reasonsEl = document.getElementById('detail-reasons');
    const windowCountEl = document.getElementById('detail-window-count');
    const windowAmountEl = document.getElementById('detail-window-amount');

    merchantEl.textContent = transaction.merchantName || 'Unknown merchant';
    amountEl.textContent = formatCurrency(Number(transaction.transactionAmount) || 0);
    dateEl.textContent = formatDate(transaction.createdAt);

    if (transaction.windowStats) {
        windowCountEl.textContent = `${transaction.windowStats.count} tx in window`;
        windowAmountEl.textContent = `${formatCurrency(transaction.windowStats.amount)} total · ${transaction.windowStats.flagged} flagged`;
    } else {
        windowCountEl.textContent = 'No window data';
        windowAmountEl.textContent = '';
    }

    const reasons = buildReasons(transaction);
    reasonsEl.innerHTML = '';
    reasons.forEach((reason) => {
        const card = document.createElement('article');
        card.className = 'reason-card';

        const icon = document.createElement('span');
        icon.className = 'reason-icon';
        icon.textContent = '⚠️';

        const body = document.createElement('div');
        const title = document.createElement('p');
        title.className = 'reason-title';
        title.textContent = reason.title;
        const copy = document.createElement('p');
        copy.className = 'reason-body';
        copy.textContent = reason.body;
        body.append(title, copy);

        card.append(icon, body);
        reasonsEl.append(card);
    });

    drawer.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
}

function closeDetailDrawer() {
    const drawer = document.getElementById('transaction-detail');
    if (!drawer) return;
    drawer.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
}

function buildReasons(transaction) {
    const reasons = [];
    if (!transaction.location) {
        reasons.push({
            title: 'Missing Location',
            body: 'No location information was provided for this transaction, which can signal abnormal behavior.'
        });
    } else if (transaction.location && /india/i.test(transaction.location) === false) {
        reasons.push({
            title: 'Unusual Location',
            body: 'This transaction originated from a location not typically associated with the account.'
        });
    }

    if (Number(transaction.transactionAmount) > 8000) {
        reasons.push({
            title: 'High Transaction Amount',
            body: 'The amount is significantly higher than the average volume observed for this card.'
        });
    }

    if (transaction.onlineTransaction && !transaction.ipAddress) {
        reasons.push({
            title: 'Online Transaction Without IP',
            body: 'An online transaction did not record an IP address, which could mean the request came from an untrusted channel.'
        });
    }

    if (reasons.length === 0) {
        reasons.push({
            title: 'Risk Score Threshold',
            body: 'The fraud risk engine flagged this transaction based on cumulative scoring rules.'
        });
    }

    return reasons;
}

function getStoredUser() {
    try {
        const raw = localStorage.getItem(CURRENT_USER_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.email === 'string' && parsed.email.trim()) {
            return parsed;
        }
    } catch (error) {
        console.warn('Unable to read stored user profile:', error);
    }
    return null;
}

function updateUserProfileUI() {
    const emailEl = document.getElementById('user-email');
    const avatarEl = document.getElementById('user-avatar');
    const signoutBtn = document.getElementById('signout-btn');

    if (!avatarEl || !signoutBtn) {
        return null;
    }

    const user = getStoredUser();
    if (user) {
        if (emailEl) {
            emailEl.textContent = user.email;
        }
        const source = user.email || user.displayName || '';
        const initial = source.trim().charAt(0).toUpperCase() || 'S';
        avatarEl.textContent = initial;
        signoutBtn.style.display = '';
    } else {
        if (emailEl) {
            emailEl.textContent = 'Guest';
        }
        avatarEl.textContent = 'S';
        signoutBtn.style.display = 'none';
    }

    return user;
}

const seededInSession = { value: localStorage.getItem(SEED_FLAG_KEY) === 'true' };

async function seedTransactions() {
    if (!db || seededInSession.value) {
        return false;
    }

    const sampleData = [
        {
            cardNumberFull: '5588963412345678',
            cardLast4: '5678',
            transactionAmount: 2499.0,
            merchantName: 'Reliance Digital',
            merchantCategory: 'Electronics',
            location: 'Mumbai, Maharashtra',
            ipAddress: '49.207.18.112',
            onlineTransaction: true,
            riskScore: 48,
            flagged: false
        },
        {
            cardNumberFull: '4645870021349987',
            cardLast4: '9987',
            transactionAmount: 899.5,
            merchantName: 'Big Bazaar',
            merchantCategory: 'Retail',
            location: 'Bengaluru, Karnataka',
            ipAddress: '122.176.23.78',
            onlineTransaction: false,
            riskScore: 22,
            flagged: false
        },
        {
            cardNumberFull: '5399986500123412',
            cardLast4: '3412',
            transactionAmount: 14500.0,
            merchantName: 'MakeMyTrip',
            merchantCategory: 'Travel',
            location: 'New Delhi, Delhi',
            ipAddress: '103.24.88.39',
            onlineTransaction: true,
            riskScore: 78,
            flagged: true
        },
        {
            cardNumberFull: '374245455400126',
            cardLast4: '0126',
            transactionAmount: 1550.75,
            merchantName: 'Swiggy DINE',
            merchantCategory: 'Restaurants',
            location: 'Hyderabad, Telangana',
            ipAddress: '',
            onlineTransaction: false,
            riskScore: 26,
            flagged: false
        },
        {
            cardNumberFull: '4895123400876543',
            cardLast4: '6543',
            transactionAmount: 3299.0,
            merchantName: 'Croma Electronics',
            merchantCategory: 'Electronics',
            location: 'Pune, Maharashtra',
            ipAddress: '106.197.12.91',
            onlineTransaction: true,
            riskScore: 41,
            flagged: false
        },
        {
            cardNumberFull: '5204109876123456',
            cardLast4: '3456',
            transactionAmount: 215.0,
            merchantName: 'Zomato Order',
            merchantCategory: 'Food Delivery',
            location: 'Chandigarh, Chandigarh',
            ipAddress: '14.139.45.3',
            onlineTransaction: true,
            riskScore: 18,
            flagged: false
        },
        {
            cardNumberFull: '6011357896543210',
            cardLast4: '3210',
            transactionAmount: 7800.0,
            merchantName: 'Lifestyle Stores',
            merchantCategory: 'Retail',
            location: 'Chennai, Tamil Nadu',
            ipAddress: '117.200.55.91',
            onlineTransaction: false,
            riskScore: 33,
            flagged: false
        },
        {
            cardNumberFull: '4024007156789902',
            cardLast4: '9902',
            transactionAmount: 48250.0,
            merchantName: 'Tanishq Jewellers',
            merchantCategory: 'Jewellery',
            location: 'Jaipur, Rajasthan',
            ipAddress: '49.36.15.77',
            onlineTransaction: true,
            riskScore: 85,
            flagged: true
        },
        {
            cardNumberFull: '4532123498760012',
            cardLast4: '0012',
            transactionAmount: 1350.0,
            merchantName: 'Metro Cash & Carry',
            merchantCategory: 'Wholesale',
            location: 'Ahmedabad, Gujarat',
            ipAddress: '',
            onlineTransaction: false,
            riskScore: 24,
            flagged: false
        },
        {
            cardNumberFull: '4123987654001122',
            cardLast4: '1122',
            transactionAmount: 635.5,
            merchantName: 'Apollo Pharmacy',
            merchantCategory: 'Healthcare',
            location: 'Lucknow, Uttar Pradesh',
            ipAddress: '59.180.214.61',
            onlineTransaction: true,
            riskScore: 14,
            flagged: false
        },
        {
            cardNumberFull: '5309456712008765',
            cardLast4: '8765',
            transactionAmount: 2575.0,
            merchantName: 'Myntra Fashion',
            merchantCategory: 'Retail',
            location: 'Kolkata, West Bengal',
            ipAddress: '223.196.112.89',
            onlineTransaction: true,
            riskScore: 39,
            flagged: false
        },
        {
            cardNumberFull: '6221260099998765',
            cardLast4: '8765',
            transactionAmount: 990.0,
            merchantName: 'IRCTC',
            merchantCategory: 'Travel',
            location: 'Varanasi, Uttar Pradesh',
            ipAddress: '124.123.17.54',
            onlineTransaction: true,
            riskScore: 27,
            flagged: false
        },
        {
            cardNumberFull: '3530111333300000',
            cardLast4: '0000',
            transactionAmount: 18500.0,
            merchantName: 'Taj Hotels',
            merchantCategory: 'Hospitality',
            location: 'Goa, Goa',
            ipAddress: '182.75.102.12',
            onlineTransaction: true,
            riskScore: 64,
            flagged: true
        },
        {
            cardNumberFull: '5456789012341234',
            cardLast4: '1234',
            transactionAmount: 425.25,
            merchantName: 'Cafe Coffee Day',
            merchantCategory: 'Cafe',
            location: 'Indore, Madhya Pradesh',
            ipAddress: '',
            onlineTransaction: false,
            riskScore: 12,
            flagged: false
        },
        {
            cardNumberFull: '4589654321097788',
            cardLast4: '7788',
            transactionAmount: 26890.0,
            merchantName: 'Flipkart Wholesale',
            merchantCategory: 'Wholesale',
            location: 'Surat, Gujarat',
            ipAddress: '115.248.201.43',
            onlineTransaction: true,
            riskScore: 71,
            flagged: true
        }
    ];

    try {
        await Promise.all(
            sampleData.map((txn) =>
                addDoc(collection(db, 'transactions'), {
                    ...txn,
                    createdAt: serverTimestamp()
                })
            )
        );
        localStorage.setItem(SEED_FLAG_KEY, 'true');
        seededInSession.value = true;
        return true;
    } catch (error) {
        console.error('Failed to seed transactions:', error);
        return false;
    }
}

async function loadTransactions() {
    const listEl = document.getElementById('transactions-list');
    const emptyEl = document.getElementById('transactions-empty');
    const flagsListEl = document.getElementById('flags-list');
    const flagsEmptyEl = document.getElementById('flags-empty');
    const refreshBtn = document.getElementById('refresh-transactions');

    if (!listEl || !emptyEl) return;

    let refreshText;
    if (refreshBtn) {
        refreshText = refreshBtn.textContent;
        refreshBtn.disabled = true;
        refreshBtn.textContent = 'Refreshing...';
    }

    if (!db) {
        setEmptyState(emptyEl, true, 'Set your Firebase config in script.js to enable data storage.');
        setEmptyState(flagsEmptyEl, true, 'Flagged transactions will appear here once Firebase is connected.');
        if (refreshBtn) {
            refreshBtn.disabled = false;
            refreshBtn.textContent = refreshText;
        }
        return;
    }

    listEl.innerHTML = '';
    if (flagsListEl) {
        flagsListEl.innerHTML = '';
    }

    try {
        const transactionsQuery = query(collection(db, 'transactions'), orderBy('createdAt', 'desc'));
        const snapshot = await getDocs(transactionsQuery);

        if (snapshot.empty) {
            if (!seededInSession.value) {
                const seeded = await seedTransactions();
                if (seeded) {
                    await loadTransactions();
                    return;
                }
            }

            setEmptyState(emptyEl, true, 'No transactions available yet. Submit one to get started.');
            setEmptyState(flagsEmptyEl, true, 'No fraud alerts at this moment.');
            return;
        }

        setEmptyState(emptyEl, false);

        let flaggedCount = 0;

        snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const item = renderTransaction(data);
            listEl.appendChild(item);

            if (data.flagged && flagsListEl) {
                flagsListEl.appendChild(renderTransaction(data));
                flaggedCount += 1;
            }
        });

        setEmptyState(flagsEmptyEl, flaggedCount === 0, flaggedCount === 0 ? 'No fraud alerts at this moment.' : null);

        if (flagsListEl) {
            bindFlaggedRowEvents(flagsListEl);
        }
    } catch (error) {
        console.error('Failed to load transactions:', error);
        setEmptyState(emptyEl, true, 'Error loading transactions. Check the console for details.');
    } finally {
        if (refreshBtn) {
            refreshBtn.disabled = false;
            refreshBtn.textContent = refreshText;
        }
    }
}

async function handleSubmit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('.primary-btn');
    const originalText = button.textContent;

    button.disabled = true;
    button.textContent = 'Processing...';

    const formData = getFormData(form);
    const risk = computeRisk(formData);

    if (!db) {
        alert('Firebase is not connected. Replace the firebaseConfig placeholders to enable saving.');
        button.disabled = false;
        button.textContent = originalText;
        return;
    }

    try {
        await addDoc(collection(db, 'transactions'), {
            ...formData,
            riskScore: risk.score,
            flagged: risk.flagged,
            createdAt: serverTimestamp()
        });

        form.reset();
        await loadTransactions();
    } catch (error) {
        console.error('Failed to save transaction:', error);
        alert('There was an error saving the transaction. Please try again.');
    } finally {
        button.disabled = false;
        button.textContent = originalText;
    }
}

function bindRefreshButton() {
    const refreshBtn = document.getElementById('refresh-transactions');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
            loadTransactions();
        });
    }
}

function bindDetailDrawerEvents() {
    const drawer = document.getElementById('transaction-detail');
    if (!drawer) return;

    const backBtn = document.getElementById('detail-back');
    const markSafeBtn = document.getElementById('detail-mark-safe');
    const disputeBtn = document.getElementById('detail-dispute');

    drawer.addEventListener('click', (event) => {
        const target = event.target;
        if (target && target.hasAttribute('data-close-detail')) {
            closeDetailDrawer();
        }
    });

    if (backBtn) {
        backBtn.addEventListener('click', () => {
            closeDetailDrawer();
        });
    }

    if (markSafeBtn) {
        markSafeBtn.addEventListener('click', () => {
            alert('Mark as Safe: connect this action to your resolution workflow.');
            closeDetailDrawer();
        });
    }

    if (disputeBtn) {
        disputeBtn.addEventListener('click', () => {
            alert('Dispute Transaction: integrate with a case management process.');
            closeDetailDrawer();
        });
    }
}

function bindFlaggedRowEvents(container) {
    if (!container) return;
    container.querySelectorAll('[data-flagged="true"]').forEach((row) => {
        row.addEventListener('click', () => {
            const serialized = row.dataset.transaction;
            if (!serialized) return;
            try {
                const parsed = JSON.parse(serialized, (key, value) => value);
                const windowStats = row.dataset.windowStats ? JSON.parse(row.dataset.windowStats) : null;
                if (windowStats) {
                    parsed.windowStats = windowStats;
                }
                hydrateDetailDrawer(parsed);
            } catch (error) {
                console.error('Unable to open detail drawer:', error);
            }
        });
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initTabs();
    bindRefreshButton();
    bindDetailDrawerEvents();

    const form = document.getElementById('transaction-form');
    if (form) {
        form.addEventListener('submit', handleSubmit);
    }

    const signoutBtn = document.getElementById('signout-btn');
    updateUserProfileUI();
    if (signoutBtn) {
        signoutBtn.addEventListener('click', async () => {
            signoutBtn.disabled = true;
            signoutBtn.textContent = 'Signing out...';
            try {
                await signOut(auth);
            } catch (error) {
                console.error('Sign out failed:', error);
                signoutBtn.disabled = false;
                signoutBtn.textContent = 'Sign out';
            }
        });
    }

    onAuthStateChanged(auth, (user) => {
        if (!user) {
            localStorage.removeItem(CURRENT_USER_KEY);
            window.location.href = 'login.html';
            return;
        }

        const profile = {
            email: user.email ?? 'Guest',
            uid: user.uid,
            displayName: user.displayName,
            lastLogin: user.metadata?.lastSignInTime ?? new Date().toISOString()
        };
        localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(profile));
        updateUserProfileUI();
        if (signoutBtn) {
            signoutBtn.disabled = false;
            signoutBtn.textContent = 'Sign out';
        }
        loadTransactions();
    });
});
