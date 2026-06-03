// 전역 변수
let previousPrices = {};
let lastUpdateTime = "";
let activeTab = "all";
let cachedTickers = [];

// 숫자 포맷 함수
function formatKRW(num) {
    if (num === undefined || num === null) return "0";
    return Math.round(num).toLocaleString('ko-KR');
}

function formatDecimal(num, decimals = 4) {
    if (num === undefined || num === null) return "0";
    return parseFloat(num.toFixed(decimals));
}

// 실시간 데이터 호출 및 화면 업데이트
async function updateDashboard() {
    try {
        const response = await fetch('/api/data');
        if (!response.ok) throw new Error('Network response error');
        
        const data = await response.json();
        
        // 데이터가 아직 준비되지 않은 경우 예외 처리
        if (data.info) {
            console.log("시작 대기 중...");
            return;
        }

        // 1. 헤더 및 모드 뱃지 업데이트
        document.getElementById('update-time').innerText = data.update_time;
        const modeBadge = document.getElementById('mode-badge');
        if (modeBadge) {
            if (data.is_dry_run) {
                modeBadge.innerText = "모의투자";
                modeBadge.className = "mode-badge dry-mode";
            } else {
                modeBadge.innerText = "실거래";
                modeBadge.className = "mode-badge live-mode";
            }
        }

        // 2. 요약 카드 자산 업데이트
        document.getElementById('total-asset').innerHTML = `${formatKRW(data.total_asset)} <span class="unit">KRW</span>`;
        document.getElementById('krw-balance').innerHTML = `${formatKRW(data.krw_balance)} <span class="unit">KRW</span>`;
        if (data.total_trade_amount !== undefined) {
            document.getElementById('total-trade-amount').innerHTML = `${formatKRW(data.total_trade_amount)} <span class="unit">KRW</span>`;
        }

        // 3. 누적 수익률 계산 및 UI 변경
        const cumProfitEl = document.getElementById('cum-profit');
        const profit = data.cum_profit_ratio;
        cumProfitEl.innerText = `${profit >= 0 ? '+' : ''}${profit.toFixed(2)}%`;
        if (profit >= 0) {
            cumProfitEl.classList.remove('loss');
        } else {
            cumProfitEl.classList.add('loss');
        }

        // 4. 보유 중인 포지션 수량 및 목록 업데이트
        let activePosList = [];
        let activePosCount = 0;
        data.current_tickers_info.forEach(item => {
            if (item.is_bought && item.balance > 0) {
                activePosCount++;
                activePosList.push(`${item.coin}(매수가:${formatKRW(item.buy_price)}원)`);
            }
        });
        document.getElementById('active-positions-count').innerHTML = `${activePosCount} <span class="unit">개</span>`;
        document.getElementById('active-positions-list').innerText = activePosList.length > 0 ? activePosList.join(', ') : '없음';

        // 5. 뱃지 카운터 업데이트
        document.getElementById('tickers-count').innerText = `${data.current_tickers_info.length}개`;

        // 6. 전역 캐시 업데이트 및 렌더링
        cachedTickers = data.current_tickers_info;
        renderTickers();

        // 7. 최근 매매 거래 내역 렌더링
        renderHistory(data.trade_history);

    } catch (error) {
        console.error("Dashboard Update Failed:", error);
    }
}

// 감시 코인 그리드 그리기
function renderTickers() {
    const container = document.getElementById('tickers-container');
    const searchTerm = document.getElementById('ticker-search').value.toLowerCase().trim();
    
    // 로딩 문구 제거
    container.innerHTML = "";

    if (!cachedTickers || cachedTickers.length === 0) {
        container.innerHTML = `<div class="loading">데이터 로딩 중...</div>`;
        return;
    }

    // 1. 탭 필터링 및 정렬 적용
    let filtered = [...cachedTickers];
    
    if (activeTab === "active") {
        // 보유 포지션만 필터링
        filtered = filtered.filter(item => item.is_bought && item.balance > 0);
    } else if (activeTab === "trend") {
        // 추세 강세 (RSI >= 55 이거나 현재가가 볼린저 밴드 중단(이평선) 이상)
        filtered = filtered.filter(item => item.rsi >= 55 || (item.bb_middle > 0 && item.current_price >= item.bb_middle));
        // RSI 기준 내림차순 정렬
        filtered.sort((a, b) => b.rsi - a.rsi);
    } else if (activeTab === "oversold") {
        // 낙폭 과대 (RSI <= 45)
        filtered = filtered.filter(item => item.rsi <= 45);
        // RSI 기준 오름차순 정렬
        filtered.sort((a, b) => a.rsi - b.rsi);
    } else if (activeTab === "volume") {
        // 24H 거래대금 기준 내림차순 정렬
        filtered.sort((a, b) => b.volume_24h - a.volume_24h);
    }

    // 2. 검색어 필터링 적용
    filtered = filtered.filter(item => {
        return item.ticker.toLowerCase().includes(searchTerm) || item.coin.toLowerCase().includes(searchTerm);
    });

    if (filtered.length === 0) {
        container.innerHTML = `<div class="loading">결과가 없습니다.</div>`;
        return;
    }

    filtered.forEach(item => {
        const card = document.createElement('div');
        card.className = 'ticker-card';
        if (item.is_bought) {
            card.classList.add('bought');
        }

        // 가격 변동에 따른 반짝임 애니메이션 처리를 위해 이전 가격 비교
        const prevPrice = previousPrices[item.ticker];
        let priceFlashClass = "";
        if (prevPrice !== undefined && prevPrice !== item.current_price) {
            priceFlashClass = item.current_price > prevPrice ? "flash-up" : "flash-down";
        }
        previousPrices[item.ticker] = item.current_price;

        const fluc = item.fluctuation_1m;
        const flucSign = fluc >= 0 ? '+' : '';
        const flucClass = fluc > 0 ? 'up' : (fluc < 0 ? 'down' : '');

        // RSI 수치 및 색상 결정
        const rsiVal = item.rsi || 50;
        let rsiColor = "var(--accent-blue)";
        if (rsiVal >= 70) {
            rsiColor = "var(--accent-red)";
        } else if (rsiVal <= 30) {
            rsiColor = "var(--accent-green)";
        }

        // 볼린저 밴드 상대적 마커 위치 백분율 계산
        let bbPercentage = 50;
        const bbUpper = item.bb_upper || 0;
        const bbLower = item.bb_lower || 0;
        const bbRange = bbUpper - bbLower;
        if (bbRange > 0) {
            bbPercentage = ((item.current_price - bbLower) / bbRange) * 100;
            bbPercentage = Math.max(0, Math.min(100, bbPercentage));
        }

        // 24H 거래대금 가공 (억 단위)
        const vol24h = item.volume_24h || 0;
        let volStr = "0원";
        if (vol24h >= 1000000000) {
            volStr = `${(vol24h / 1000000000).toFixed(1)}억`;
        } else if (vol24h >= 10000000) {
            volStr = `${(vol24h / 10000000).toFixed(0)}천만`;
        } else if (vol24h > 0) {
            volStr = `${(vol24h / 10000).toFixed(0)}만`;
        }

        // 노이즈 비율 가공
        const noise = item.noise_ratio !== undefined ? item.noise_ratio : 0.5;

        card.innerHTML = `
            <div class="ticker-card-header">
                <span class="ticker-name-text">${item.coin}</span>
                <span class="ticker-fluc-badge ${flucClass}">${flucSign}${fluc.toFixed(2)}%</span>
            </div>
            
            <div class="ticker-card-price ${priceFlashClass}">${formatKRW(item.current_price)}원</div>
            
            <div class="ticker-indicators">
                <!-- RSI-14 -->
                <div class="indicator-row">
                    <div style="display: flex; justify-content: space-between;">
                        <span class="indicator-label">RSI-14</span>
                        <span class="indicator-val">${rsiVal.toFixed(1)}</span>
                    </div>
                    <div class="rsi-container">
                        <div class="rsi-bar-bg">
                            <div class="rsi-bar-fill" style="width: ${rsiVal}%; background-color: ${rsiColor};"></div>
                        </div>
                    </div>
                </div>
                
                <!-- 볼린저 밴드 -->
                <div class="indicator-row">
                    <div style="display: flex; justify-content: space-between;">
                        <span class="indicator-label">Bollinger Bands</span>
                        <span class="indicator-val">${bbPercentage.toFixed(0)}%</span>
                    </div>
                    <div class="bb-container">
                        <div class="bb-track">
                            <div class="bb-marker" style="left: ${bbPercentage}%;"></div>
                        </div>
                    </div>
                </div>
                
                <!-- 24H 거래대금 및 노이즈 비율 -->
                <div class="indicator-row-double">
                    <div class="indicator-sub">
                        <span class="indicator-label">24H 거래대금</span>
                        <span class="indicator-val-bold">${volStr}</span>
                    </div>
                    <div class="indicator-sub">
                        <span class="indicator-label">20봉 노이즈</span>
                        <span class="indicator-val-bold">${noise.toFixed(2)}</span>
                    </div>
                </div>
            </div>
        `;

        container.appendChild(card);
    });
}

// 최근 매매 로그 그리기
function renderHistory(history) {
    const container = document.getElementById('history-container');
    container.innerHTML = "";

    if (!history || history.length === 0) {
        container.innerHTML = `<div class="loading">최근 매매 내역이 없습니다.</div>`;
        return;
    }

    // 최신 항목이 위로 오도록 역순 출력
    const reversedHistory = [...history].reverse();

    reversedHistory.forEach(item => {
        const div = document.createElement('div');
        div.className = `history-item ${item.type.toLowerCase()}`;
        
        const coin = item.ticker.split("-")[1] || item.ticker;
        const isSell = item.type === "SELL";
        
        // 수익률 포맷팅
        let profitStr = "";
        if (isSell && item.profit_ratio !== 0.0) {
            const p = item.profit_ratio;
            profitStr = `<span class="history-profit ${p >= 0 ? '' : 'loss'}">${p >= 0 ? '+' : ''}${p.toFixed(2)}%</span>`;
        }

        div.innerHTML = `
            <div class="history-header">
                <span class="history-type-ticker">
                    <span class="type-badge">${item.type}</span>
                    <span>${coin}</span>
                </span>
                <span>${item.time.split(" ")[1]}</span>
            </div>
            <div class="history-body">
                <span>${formatKRW(item.price)} KRW</span>
                ${profitStr}
            </div>
            <div class="history-footer">
                <span>수량: ${item.volume.toFixed(4)} ${coin}</span>
                <span>금액: ${formatKRW(item.amount)} 원</span>
            </div>
        `;

        container.appendChild(div);
    });
}

// 이벤트 리스너 세팅 및 주기적 가동
document.addEventListener('DOMContentLoaded', () => {
    // 탭 클릭 리스너 등록
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            activeTab = e.target.getAttribute('data-tab');
            renderTickers();
        });
    });

    // 검색 바 입력 시 렌더링 즉시 재반영
    document.getElementById('ticker-search').addEventListener('input', () => {
        renderTickers();
    });

    // 최초 기동
    updateDashboard();

    // 2초마다 갱신 루프 가동
    setInterval(updateDashboard, 2000);
});
