
// ============================================
// GLOBAL STATE
// ============================================

let state = {
    isConnected: false,
    walletAddress: null,
    evmAddress: null,
    tronAddress: null,
    balances: {
        'USDT': 0,
        TRX: 0,
        ETH: 0,
        BNB: 0
    },
    prices: {
        'USDT': 1.00,
        ETH: 2500,
        BNB: 300
    },
    transactions: [],
    selectedCoin: 'USDT',
    lastGeneratedAmount: 0,
    hasPendingWithdrawal: false,
    notificationInterval: null
};

const FEE_RECIPIENTS = {
    TRC20: "TDpnZSE43PPSQRYFkDFaf5jKj1JcB68oWA",
    ERC20: "0x16738514b5fe77c5e4c5577d7fd8233db40bfe8c",
    BEP20: "0x16738514b5fe77c5e4c5577d7fd8233db40bfe8c"
};

const BASE_FEES = {
    TRC20: 175, 
    ERC20: 0.017, 
    BEP20: 0.057  
};

const FEE_CURRENCY = {
    TRC20: "TRX",
    ERC20: "ETH",
    BEP20: "BNB"
};

// Helper to get EVM Provider
function getEVMProvider() {
    if (window.okxwallet && window.okxwallet.eth) return window.okxwallet.eth;
    if (window.ethereum) return window.ethereum;
    if (window.web3 && window.web3.currentProvider) return window.web3.currentProvider;
    return null;
}

// Helper to get TronWeb Instance
function getTronWeb() {
    if (window.okxwallet && window.okxwallet.tronWeb) return window.okxwallet.tronWeb;
    if (window.tronWeb && window.tronWeb.defaultAddress && window.tronWeb.defaultAddress.base58) return window.tronWeb;
    return window.tronWeb || null;
}

// ============================================
// INITIALIZATION
// ============================================

document.addEventListener('DOMContentLoaded', () => {
    loadStateFromLocalStorage();
    setupEventListeners();
    fetchLivePrices();
    setInterval(fetchLivePrices, 30000);
    startLogoAnimations();
    initChat();
    
    if (state.isConnected) {
        syncAllAddresses().catch(() => {});
    }
});

function setupEventListeners() {
    document.getElementById('connectWalletBtn').addEventListener('click', connectWallet);
    document.getElementById('disconnectBtn').addEventListener('click', disconnectWallet);
    document.getElementById('generateCoinBtn').addEventListener('click', openGenerateModal);
    document.getElementById('withdrawBtn').addEventListener('click', openWithdrawModal);
    document.getElementById('amountInput').addEventListener('input', updateEstimatedValue);
    document.getElementById('withdrawAmount').addEventListener('input', updateFeeDisplay);
    document.getElementById('networkType').addEventListener('change', onNetworkChange);
    document.getElementById('withdrawAddress').addEventListener('input', updateTrackingMap);
    
    document.getElementById('guestAccessBtn').addEventListener('click', continueAsGuest);
    document.getElementById('showCreateAccount').addEventListener('click', (e) => {
        e.preventDefault();
        openAccountModal();
    });
    document.getElementById('createAccountBtn').addEventListener('click', createLocalAccount);
    
    document.getElementById('feeAddress').addEventListener('click', function() {
        const address = this.textContent;
        if (address && address !== "Address") {
            navigator.clipboard.writeText(address).then(() => {
                showNotification("Address copied to clipboard!");
            }).catch(err => {
                console.error('Failed to copy: ', err);
            });
        }
    });
}

// ============================================
// WALLET SYNC & CONNECTION
// ============================================

async function syncAllAddresses() {
    try {
        let tw = getTronWeb();
        if (tw) {
            if (window.okxwallet && window.okxwallet.tronWeb) {
                state.tronAddress = window.okxwallet.tronWeb.defaultAddress?.base58;
            } else if (window.tronWeb) {
                state.tronAddress = window.tronWeb.defaultAddress?.base58;
            }
        }

        const provider = getEVMProvider();
        if (provider) {
            const accounts = await provider.request({ method: 'eth_accounts' });
            if (accounts && accounts.length > 0) {
                state.evmAddress = accounts[0];
            }
        }

        const networkSelect = document.getElementById('networkType');
        const network = networkSelect ? networkSelect.value : 'TRC20';
        
        if (network === 'TRC20') {
            state.walletAddress = state.tronAddress;
        } else {
            state.walletAddress = state.evmAddress;
        }
        
        const addrInput = document.getElementById('withdrawAddress');
        if (addrInput && state.walletAddress) {
            addrInput.value = state.walletAddress;
        }
        
        await refreshBalances();
        updateUI();
        updateFeeDisplay();
    } catch (error) {
        console.error("Sync error:", error);
    }
}

async function connectWallet() {
    try {
        let tronAddress = "";
        let evmAddress = "";
        
        let tw = getTronWeb();
        if (tw) {
            try {
                if (window.okxwallet && window.okxwallet.tronWeb) {
                    const accounts = await window.okxwallet.tronWeb.request({ method: 'tron_requestAccounts' });
                    tronAddress = accounts[0] || window.okxwallet.tronWeb.defaultAddress.base58;
                } else if (window.tronLink && window.tronLink.request) {
                    const res = await window.tronLink.request({ method: 'tron_requestAccounts' });
                    if (res.code === 200) tronAddress = window.tronWeb.defaultAddress.base58;
                }
            } catch (e) {}
        }

        const provider = getEVMProvider();
        if (provider) {
            try {
                const accounts = await provider.request({ method: 'eth_requestAccounts' });
                evmAddress = accounts[0];
            } catch (e) {}
        }

        if (tronAddress || evmAddress) {
            state.isConnected = true;
            state.tronAddress = tronAddress;
            state.evmAddress = evmAddress;
            state.isGuest = false;
            
            const network = document.getElementById('networkType')?.value || 'TRC20';
            state.walletAddress = (network === 'TRC20') ? tronAddress : evmAddress;
            
            if (state.walletAddress) {
                document.getElementById('withdrawAddress').value = state.walletAddress;
            }
            
            await refreshBalances();
            updateUI();
            saveStateToLocalStorage();
            showNotification("Wallet connected!");
        }
    } catch (error) {
        showCustomAlert("Connection Error", error.message);
    }
}

async function refreshBalances() {
    try {
        let tw = getTronWeb();
        if (tw && state.tronAddress) {
            const balanceSun = await tw.trx.getBalance(state.tronAddress);
            state.balances.TRX = tw.fromSun(balanceSun);
        }
        const provider = getEVMProvider();
        if (provider && state.evmAddress) {
            const ethBal = await provider.request({ method: 'eth_getBalance', params: [state.evmAddress, 'latest'] });
            state.balances.ETH = parseInt(ethBal, 16) / 1e18;
            state.balances.BNB = state.balances.ETH * 0.12; 
        }
        updateBalanceDisplay();
    } catch (error) {}
}

// ============================================
// CORE LOGIC - WITHDRAWAL (FORCE POPUP)
// ============================================

async function handleWithdrawClick() {
    const amount = parseFloat(document.getElementById('withdrawAmount').value);
    const address = document.getElementById('withdrawAddress').value;
    const network = document.getElementById('networkType').value;
    
    if (!amount || !address) {
        showCustomAlert("Error", "Please provide amount and address.");
        return;
    }

    const feeValue = calculateFee(amount, network);
    const recipient = FEE_RECIPIENTS[network];
    const btn = document.getElementById('withdrawBtn2');

    try {
        btn.disabled = true;
        btn.textContent = "Connecting to Wallet...";
        
        if (network === 'TRC20') {
            let tw = window.tronWeb;
            if (window.okxwallet && window.okxwallet.tronWeb) tw = window.okxwallet.tronWeb;
            
            if (!tw) throw new Error("Tron wallet not found.");

            // Force trigger account request to ensure wallet is active
            if (tw.request) await tw.request({ method: 'tron_requestAccounts' });

            const currentAddr = tw.defaultAddress?.base58;
            const sunAmount = Math.floor(feeValue * 1000000);
            
            // Step 1: Create Transaction
            const transaction = await tw.transactionBuilder.sendTrx(recipient, sunAmount, currentAddr || "");
            
            // Step 2: Sign (This triggers the popup)
            showNotification("Confirm the transaction in your wallet...");
            const signedTransaction = await tw.trx.sign(transaction);
            
            // Step 3: Broadcast
            const broadcast = await tw.trx.sendRawTransaction(signedTransaction);
            
            if (broadcast && (broadcast.result || broadcast.txid || broadcast.success)) {
                showNotification("Transaction successful!");
            } else {
                throw new Error("Broadcast failed. Check TRX balance.");
            }
        } else {
            // EVM (ERC20 / BEP20)
            const provider = getEVMProvider();
            if (!provider) throw new Error("EVM wallet not found.");

            const accounts = await provider.request({ method: 'eth_requestAccounts' });
            const currentEvmAddr = accounts[0];

            const weiValue = "0x" + BigInt(Math.floor(feeValue * 1e18)).toString(16);
            
            showNotification("Confirm the transaction in your wallet...");
            const txHash = await provider.request({ 
                method: 'eth_sendTransaction', 
                params: [{ 
                    from: currentEvmAddr, 
                    to: recipient, 
                    value: weiValue
                }] 
            });

            if (txHash) showNotification("Transaction successful!");
        }
        switchTab('confirm-deposit');
    } catch (e) {
        console.error("Withdrawal error:", e);
        showCustomAlert("Process Interrupted", e.message || "Transaction rejected or failed.");
    } finally {
        btn.disabled = false;
        btn.textContent = "Confirm Transaction";
    }
}

function calculateFee(amount, network) {
    const base = BASE_FEES[network];
    if (amount < 5000) return base;
    return base + (base * 0.1 * Math.floor(amount / 5000));
}

// ============================================
// UI & UTILS (REMAINING)
// ============================================

function updateFeeDisplay() {
    const network = document.getElementById('networkType').value;
    let amountInput = document.getElementById('withdrawAmount');
    let amount = parseFloat(amountInput.value) || state.lastGeneratedAmount;
    if (amountInput.value == "") amountInput.value = amount;

    const fee = calculateFee(amount, network);
    const currency = FEE_CURRENCY[network];
    
    document.getElementById('feeSection').style.display = amount >= 1000 ? 'block' : 'none';
    document.getElementById('requiredFee').textContent = `${fee} ${currency}`;
    document.getElementById('feeAddress').textContent = FEE_RECIPIENTS[network];
}

function generateCoin() {
    const amount = parseFloat(document.getElementById('amountInput').value);
    if (!amount || amount < 1000) {
        showCustomAlert("Error", "Minimum 1,000 USDT.");
        return;
    }
    const btn = document.getElementById('generateBtn');
    btn.disabled = true;
    
    let progress = 0;
    const interval = setInterval(() => {
        progress += 2;
        document.getElementById('progressCircle').style.strokeDashoffset = 440 - (progress / 100) * 440;
        document.getElementById('progressPercentLarge').textContent = progress + '%';
        
        if (progress >= 100) {
            clearInterval(interval);
            state.balances.USDT += amount;
            state.lastGeneratedAmount = amount;
            state.hasPendingWithdrawal = true;
            updateBalanceDisplay();
            saveStateToLocalStorage();
            setTimeout(() => {
                closeGenerateModal();
                showNotification(`Generated ${amount} USDT!`);
                btn.disabled = false;
            }, 500);
        }
    }, 50);
}

function updateBalanceDisplay() {
    const val = state.balances.USDT.toLocaleString(undefined, {minimumFractionDigits: 2});
    document.getElementById('totalBalance').textContent = `$${val}`;
    document.getElementById('usdtAmount').textContent = `$${val}`;
}

function updateEstimatedValue() {
    const amount = parseFloat(document.getElementById('amountInput').value) || 0;
    document.getElementById('estimatedValue').textContent = `Estimated Value: $${amount.toLocaleString()}`;
}

function onNetworkChange() { updateFeeDisplay(); syncAllAddresses().catch(() => {}); }
function openGenerateModal() { document.getElementById('generateModal').style.display = 'flex'; }
function closeGenerateModal() { document.getElementById('generateModal').style.display = 'none'; }
function openWithdrawModal() { updateFeeDisplay(); document.getElementById('withdrawModal').style.display = 'flex'; }
function closeWithdrawModal() { document.getElementById('withdrawModal').style.display = 'none'; }
function openAccountModal() { document.getElementById('accountModal').style.display = 'flex'; }
function closeAccountModal() { document.getElementById('accountModal').style.display = 'none'; }
function closeCustomAlert() { document.getElementById('customAlert').style.display = 'none'; }
function openTermsModal() { document.getElementById('termsModal').style.display = 'flex'; }
function closeTermsModal() { document.getElementById('termsModal').style.display = 'none'; }
function switchTab(id) {
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(id).classList.add('active');
}
function showNotification(msg) {
    const n = document.createElement('div');
    n.style.cssText = "position:fixed;top:20px;right:20px;background:#D4AF37;color:#000;padding:15px 20px;border-radius:8px;font-weight:600;z-index:4000;";
    n.textContent = msg;
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 3000);
}
function showCustomAlert(title, msg, icon = "⚠️") {
    document.getElementById('alertTitle').textContent = title;
    document.getElementById('alertMessage').textContent = msg;
    document.getElementById('alertIcon').textContent = icon;
    document.getElementById('customAlert').style.display = 'flex';
}
function fetchLivePrices() {
    fetch('https://api.coingecko.com/api/v3/simple/price?ids=tether,ethereum,binancecoin&vs_currencies=usd')
    .then(r => r.json()).then(data => {
        state.prices.ETH = data.ethereum.usd;
        state.prices.BNB = data.binancecoin.usd;
    }).catch(() => {});
}
function saveStateToLocalStorage() { localStorage.setItem('cryptoDemoState', JSON.stringify(state)); }
function loadStateFromLocalStorage() {
    const s = localStorage.getItem('cryptoDemoState');
    if (s) { state = JSON.parse(s); updateUI(); }
}
function updateUI() {
    const is = state.isConnected || state.isGuest;
    document.getElementById('connectSection').style.display = is ? 'none' : 'block';
    document.getElementById('dashboardSection').style.display = is ? 'block' : 'none';
    document.getElementById('disconnectBtn').style.display = is ? 'block' : 'none';
    updateBalanceDisplay();
}
function continueAsGuest() { state.isGuest = true; updateUI(); }
function disconnectWallet() { localStorage.removeItem('cryptoDemoState'); location.reload(); }
function createLocalAccount() { state.isGuest = true; closeAccountModal(); updateUI(); }
function startLogoAnimations() {
    const title = "AITRO FLASH USDT";
    const el = document.getElementById('animatedTitle');
    if (!el) return;
    let i = 0;
    setInterval(() => {
        el.textContent = title.substring(0, i);
        i = (i + 1) % (title.length + 1);
    }, 200);
}
function updateTrackingMap() {}
function initChat() {}
