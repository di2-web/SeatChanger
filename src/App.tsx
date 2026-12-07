import { useState, useEffect, useRef, useCallback } from 'react'
import { BrowserRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom'
import SeatMapping from './SeatComponents'
import HistoryPage from './HistoryPage'
import SettingsPage from './SettingsPage'
import { ToastContainer, showToast } from './Toast'
import LayoutEditorModal from './LayoutEditorModal'
import { type SeatLayout, DEFAULT_LAYOUTS } from './types/layout'
import {
  fetchSeatLayouts,
  saveSeatLayouts,
  fetchSeatHistory,
  saveSeatData,
  fetchCurrentSeat,
  fetchSettingsData,
  performShuffle,
  type SeatEntry,
} from './services/dataService'
import {
  generateSeatAssets,
  type GeneratedSeatAssets,
} from './utils/exportSeatMap'
import './App.css'

function ShareArrowIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <polyline points="16 6 12 2 8 6" />
      <line x1="12" y1="2" x2="12" y2="15" />
    </svg>
  )
}

function SeatPage() {
  const [seatMap, setSeatMap] = useState<SeatEntry[]>([])
  const [layouts, setLayouts] = useState<SeatLayout[]>(DEFAULT_LAYOUTS)
  const [activeLayoutId, setActiveLayoutId] = useState<string>(DEFAULT_LAYOUTS[0].id)
  const [showLayoutModal, setShowLayoutModal] = useState(false)
  const [loading, setLoading] = useState(true)
  const [shuffling, setShuffling] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [showShareModal, setShowShareModal] = useState(false)

  // Swap mode
  const [swapMode, setSwapMode] = useState(false)
  const [selectedSeatIdx, setSelectedSeatIdx] = useState<number | null>(null)

  // Pre-generated PNG & PDF cache for instant share
  const readyAssetsRef = useRef<GeneratedSeatAssets | null>(null)
  const assetsPromiseRef = useRef<Promise<GeneratedSeatAssets | null> | null>(null)

  const activeLayout = layouts.find(l => l.id === activeLayoutId) || layouts[0] || DEFAULT_LAYOUTS[0]

  // 初期データ取得 (Firestore / Local)
  useEffect(() => {
    let ignore = false

    const loadInitialData = async () => {
      try {
        const [layoutData, currentSeatData, historyData] = await Promise.all([
          fetchSeatLayouts(),
          fetchCurrentSeat(),
          fetchSeatHistory(),
        ])

        if (!ignore) {
          if (layoutData && Array.isArray(layoutData.layouts) && layoutData.layouts.length > 0) {
            setLayouts(layoutData.layouts)
            if (layoutData.activeLayoutId) {
              setActiveLayoutId(layoutData.activeLayoutId)
            }
          }

          if (currentSeatData && currentSeatData.length > 0) {
            setSeatMap(currentSeatData)
          } else if (historyData && Array.isArray(historyData) && historyData.length > 0) {
            setSeatMap(historyData[0].seatMap)
          }
        }
      } catch (error) {
        console.error('初回データの取得に失敗しました:', error)
      } finally {
        if (!ignore) {
          setLoading(false)
        }
      }
    }

    loadInitialData()

    return () => {
      ignore = true
    }
  }, [])

  // 座席表やレイアウトが変わったらバックグラウンドで即座に画像・PDFを生成してキャッシュ
  useEffect(() => {
    if (seatMap.length === 0) {
      readyAssetsRef.current = null
      assetsPromiseRef.current = null
      return
    }

    let cancelled = false
    readyAssetsRef.current = null
    const promise = generateSeatAssets(seatMap, activeLayout).then((assets) => {
      if (!cancelled) {
        readyAssetsRef.current = assets
      }
      return assets
    })
    assetsPromiseRef.current = promise

    return () => {
      cancelled = true
    }
  }, [seatMap, activeLayout])

  const handleLayoutSelect = async (newId: string) => {
    setActiveLayoutId(newId)
    try {
      await saveSeatLayouts(layouts, newId)
    } catch (e) {
      console.error('アクティブレイアウトの保存に失敗しました:', e)
    }
  }

  const doShuffle = async () => {
    setShuffling(true)
    try {
      const settings = await fetchSettingsData()
      const currentActive =
        layouts.find(l => l.id === activeLayoutId) || layouts[0] || DEFAULT_LAYOUTS[0]
      const frontRowStudents =
        Array.isArray(currentActive.frontRowStudents) && currentActive.frontRowStudents.length > 0
          ? currentActive.frontRowStudents
          : (settings.patternFrontRows?.[currentActive.id] || settings.frontRowStudents || [])

      const newSeatMap = performShuffle(
        settings.classmates,
        frontRowStudents,
        currentActive
      )

      setSeatMap(newSeatMap)
      setSwapMode(false)
      setSelectedSeatIdx(null)

      // 席替えと同時に画像・PDFを先行生成
      readyAssetsRef.current = null
      const prebuildPromise = generateSeatAssets(newSeatMap, currentActive).then((assets) => {
        readyAssetsRef.current = assets
        return assets
      })
      assetsPromiseRef.current = prebuildPromise

      const saveRes = await saveSeatData(newSeatMap, 'shuffle')
      const msg = saveRes.firestore
        ? '席替えを実行し、Firestoreと履歴に保存しました'
        : '席替えを実行し、履歴に保存しました'
      showToast(msg, 'success')
      setShowShareModal(true)
    } catch (error) {
      console.error('席替えデータの取得に失敗しました:', error)
      showToast('席替えに失敗しました', 'error')
    } finally {
      setShuffling(false)
    }
  }

  const handleShuffle = () => {
    if (shuffling) return
    doShuffle()
  }

  // Swap mode handlers
  const toggleSwapMode = () => {
    setSwapMode(prev => !prev)
    setSelectedSeatIdx(null)
  }

  const handleSeatClick = useCallback((idx: number) => {
    if (selectedSeatIdx === null) {
      setSelectedSeatIdx(idx)
    } else if (selectedSeatIdx === idx) {
      setSelectedSeatIdx(null)
    } else {
      setSeatMap(prev => {
        const next = [...prev];
        [next[selectedSeatIdx], next[idx]] = [next[idx], next[selectedSeatIdx]]
        return next
      })
      setSelectedSeatIdx(null)
      showToast('席を交換しました', 'success')
    }
  }, [selectedSeatIdx])

  const downloadBothFiles = (assets: GeneratedSeatAssets) => {
    const link = document.createElement('a')
    link.href = assets.pngDataUrl
    link.download = 'seat-map.png'
    link.click()

    setTimeout(() => {
      assets.pdf.save('seat-map.pdf')
    }, 200)
  }

  const shareImageAndPdf = async () => {
    if (sharing) return

    if (swapMode || selectedSeatIdx !== null) {
      setSwapMode(false)
      setSelectedSeatIdx(null)
    }

    // キャッシュ済みなら即座に同期的に navigator.share を呼び出してユーザージェスチャーを維持する
    const cached = readyAssetsRef.current
    if (cached) {
      const shareData: ShareData = {
        title: '座席表',
        text: '席替え結果（画像・PDF）',
        files: [cached.imageFile, cached.pdfFile],
      }

      if (navigator.share && navigator.canShare && navigator.canShare(shareData)) {
        setSharing(true)
        try {
          await navigator.share(shareData)
          showToast('画像とPDFを共有しました', 'success')
          setShowShareModal(false)
          return
        } catch (shareError) {
          if (shareError instanceof Error && shareError.name === 'AbortError') {
            return
          }
          console.warn('Web Share APIでの共有に失敗したためダウンロードにフォールバックします:', shareError)
        } finally {
          setSharing(false)
        }
      }

      downloadBothFiles(cached)
      showToast('画像とPDFをダウンロードしました', 'info')
      setShowShareModal(false)
      return
    }

    setSharing(true)
    try {
      const assets =
        (assetsPromiseRef.current ? await assetsPromiseRef.current : null) ||
        (await generateSeatAssets(seatMap, activeLayout))

      if (!assets) {
        showToast('画像とPDFの生成に失敗しました', 'error')
        return
      }
      readyAssetsRef.current = assets

      const shareData: ShareData = {
        title: '座席表',
        text: '席替え結果（画像・PDF）',
        files: [assets.imageFile, assets.pdfFile],
      }

      if (navigator.share && navigator.canShare && navigator.canShare(shareData)) {
        try {
          await navigator.share(shareData)
          showToast('画像とPDFを共有しました', 'success')
          setShowShareModal(false)
          return
        } catch (shareError) {
          if (shareError instanceof Error && shareError.name === 'AbortError') {
            return
          }
          console.warn('Web Share APIでの共有に失敗したためダウンロードにフォールバックします:', shareError)
        }
      }

      downloadBothFiles(assets)
      showToast('画像とPDFをダウンロードしました', 'info')
      setShowShareModal(false)
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') {
        console.error('共有に失敗しました:', error)
        showToast('共有に失敗しました', 'error')
      }
    } finally {
      setSharing(false)
    }
  }

  if (loading) {
    return (
      <div className="page-container">
        <div className="loading-spinner">読み込み中...</div>
      </div>
    )
  }

  return (
    <>
      <div className="action-bar">
        {/* 配置パターンの選択＆編集 */}
        <div className="action-group layout-selector-group">
          <label htmlFor="layout-select" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text)' }}>
            配置パターン:
          </label>
          <select
            id="layout-select"
            className="layout-select"
            value={activeLayoutId}
            onChange={(e) => handleLayoutSelect(e.target.value)}
          >
            {layouts.map(l => {
              const seatCount = l.seats ? l.seats.filter(Boolean).length : 0
              return (
                <option key={l.id} value={l.id}>
                  {l.name} ({l.columns}列×{l.rows}行 / {seatCount}席)
                </option>
              )
            })}
          </select>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => setShowLayoutModal(true)}
            title="配置パターンを編集・作成"
          >
            配置編集
          </button>
        </div>

        {/* 席替え・手動交換・共有アクション */}
        <div className="action-group">
          <button
            className="btn btn-primary"
            onClick={handleShuffle}
            disabled={shuffling}
          >
            {shuffling ? '処理中...' : '席替え'}
          </button>
          <button
            className={`btn ${swapMode ? 'btn-secondary' : 'btn-outline'}`}
            onClick={toggleSwapMode}
            disabled={seatMap.length === 0}
          >
            {swapMode ? '交換モード終了' : '手動交換'}
          </button>
          <button
            className="btn btn-outline"
            onClick={shareImageAndPdf}
            disabled={seatMap.length === 0 || sharing}
          >
            <ShareArrowIcon size={15} />
            {sharing ? '共有中...' : '共有'}
          </button>
        </div>
      </div>

      {swapMode && (
        <div className="swap-status">
          {selectedSeatIdx !== null
            ? '交換相手の席をクリックしてください'
            : '交換したい席をクリックしてください'}
        </div>
      )}

      {seatMap.length > 0 ? (
        <div className="seat-scroll-container">
          <div
            id="print-target"
            style={{
              background: 'var(--bg)',
              padding: '32px',
              color: 'var(--text-h)',
              boxSizing: 'border-box',
            }}
          >
            <SeatMapping
              seatMap={seatMap}
              layout={activeLayout}
              onSeatClick={swapMode ? handleSeatClick : undefined}
              selectedSeatIdx={selectedSeatIdx}
              swapMode={swapMode}
            />
          </div>
        </div>
      ) : (
        <div className="empty-state">
          <p>まだ席替えが行われていません</p>
          <p className="empty-state-sub">「席替え」ボタンを押して開始してください</p>
        </div>
      )}

      <LayoutEditorModal
        isOpen={showLayoutModal}
        onClose={() => setShowLayoutModal(false)}
        activeLayoutId={activeLayoutId}
        currentLayouts={layouts}
        onLayoutsUpdated={(updatedLayouts, newActiveId) => {
          setLayouts(updatedLayouts)
          setActiveLayoutId(newActiveId)
        }}
        totalStudents={40}
      />

      {showShareModal && (
        <div className="modal-overlay" onClick={() => setShowShareModal(false)}>
          <div className="modal-content share-popup-modal" onClick={e => e.stopPropagation()}>
            <button
              className="modal-close"
              onClick={() => setShowShareModal(false)}
              aria-label="閉じる"
            >
              ✕
            </button>

            <button
              type="button"
              className="share-popup-icon-btn"
              onClick={shareImageAndPdf}
              disabled={sharing}
              title="画像とPDFを共有"
            >
              <ShareArrowIcon size={30} />
            </button>

            <h2 className="modal-title">席替え完了・履歴に保存しました</h2>
            <p className="modal-description share-popup-desc">
              共有マークを押すと、座席表の画像（PNG）とPDFをまとめて共有できます。
            </p>

            <div className="share-popup-actions">
              <button
                type="button"
                className="btn btn-primary share-popup-primary-btn"
                onClick={shareImageAndPdf}
                disabled={sharing}
              >
                <ShareArrowIcon size={16} />
                {sharing ? '共有中...' : '画像とPDFを共有'}
              </button>
              <button
                type="button"
                className="btn btn-outline share-popup-close-btn"
                onClick={() => setShowShareModal(false)}
                disabled={sharing}
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function App() {
  return (
    <BrowserRouter>
      <header className="app-header">
        <h1 className="app-title">Seat Changer</h1>
        <nav className="app-nav">
          <NavLink to="/" end className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
            座席表
          </NavLink>
          <NavLink to="/history" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
            履歴
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
            設定
          </NavLink>
        </nav>
      </header>

      <main>
        <Routes>
          <Route path="/" element={<SeatPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      <ToastContainer />
    </BrowserRouter>
  )
}

export default App
