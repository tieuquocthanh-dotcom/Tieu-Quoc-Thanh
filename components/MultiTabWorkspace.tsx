import React, { useState, useEffect, useCallback } from 'react';
import { Columns2, Rows2, Plus, X, Check, Maximize2, Minimize2, ArrowLeft } from 'lucide-react';

export interface WorkspaceTabItem<T extends string> {
  id: T;
  label: string;
  icon: React.ReactNode;
}

type WorkspaceLayout = 'columns' | 'stack';

interface MultiTabWorkspaceProps<T extends string> {
  headerLeft: React.ReactNode;
  tabs: WorkspaceTabItem<T>[];
  defaultTab: T;
  storageKey?: string;
  renderTab: (tabId: T, helpers: { isCompactPane: boolean; switchTab: (target: T) => void }) => React.ReactNode;
}

export function MultiTabWorkspace<T extends string>({
  headerLeft,
  tabs,
  defaultTab,
  storageKey,
  renderTab,
}: MultiTabWorkspaceProps<T>) {
  const validTabIds = tabs.map((t) => t.id);

  const [openTabs, setOpenTabs] = useState<T[]>(() => {
    if (storageKey) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.openTabs)) {
            const filtered = parsed.openTabs.filter((id: any): id is T =>
              validTabIds.includes(id)
            );
            if (filtered.length > 0) return filtered;
          }
        }
      } catch (e) {
        // ignore storage errors
      }
    }
    return [validTabIds.includes(defaultTab) ? defaultTab : tabs[0]?.id].filter(Boolean) as T[];
  });

  const [layout, setLayout] = useState<WorkspaceLayout>(() => {
    if (storageKey) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.layout === 'columns' || parsed.layout === 'stack') {
            return parsed.layout;
          }
        }
      } catch (e) {
        // ignore storage errors
      }
    }
    return 'columns';
  });

  // Ensure openTabs stay valid if available tabs change (e.g. role updates)
  useEffect(() => {
    setOpenTabs((prev) => {
      const valid = prev.filter((id) => validTabIds.includes(id));
      if (valid.length > 0 && valid.length === prev.length) return prev;
      if (valid.length > 0) return valid;
      const fallback = validTabIds.includes(defaultTab) ? defaultTab : tabs[0]?.id;
      return fallback ? [fallback] : [];
    });
  }, [tabs.map((t) => t.id).join(','), defaultTab]);

  useEffect(() => {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ openTabs, layout }));
    } catch (e) {
      // ignore storage errors
    }
  }, [openTabs, layout, storageKey]);

  const isMultiView = openTabs.length >= 2;

  const handlePrimaryTabClick = useCallback(
    (tabId: T) => {
      setOpenTabs((prev) => {
        if (prev.length >= 2) {
          // In multi-view mode, clicking a tab toggles it on/off (minimum 1 tab open)
          if (prev.includes(tabId)) {
            return prev.length > 1 ? prev.filter((id) => id !== tabId) : prev;
          }
          return [...prev, tabId];
        }
        // In single-tab mode, switch directly to clicked tab
        return [tabId];
      });
    },
    []
  );

  const handleToggleExtraTab = useCallback((tabId: T, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenTabs((prev) => {
      if (prev.includes(tabId)) {
        if (prev.length <= 1) return prev;
        return prev.filter((id) => id !== tabId);
      }
      return [...prev, tabId];
    });
  }, []);

  const handleEnableMultiView = useCallback(() => {
    setOpenTabs((prev) => {
      if (prev.length >= 2) {
        return [prev[0]];
      }
      const current = prev[0] || defaultTab;
      const nextTab = tabs.find((t) => t.id !== current)?.id;
      return nextTab ? [current, nextTab] : prev;
    });
  }, [tabs, defaultTab]);

  const handleFocusSingleTab = useCallback((tabId: T) => {
    setOpenTabs([tabId]);
  }, []);

  const handleClosePane = useCallback((tabId: T) => {
    setOpenTabs((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((id) => id !== tabId);
    });
  }, []);

  const handleMovePaneLeft = useCallback((tabId: T) => {
    setOpenTabs((prev) => {
      const idx = prev.indexOf(tabId);
      if (idx <= 0) return prev;
      const next = [...prev];
      const temp = next[idx - 1];
      next[idx - 1] = next[idx];
      next[idx] = temp;
      return next;
    });
  }, []);

  const handleSwitchTabFromChild = useCallback((targetTab: T) => {
    setOpenTabs((prev) => {
      if (prev.length >= 2) {
        if (prev.includes(targetTab)) return prev;
        return [targetTab, ...prev];
      }
      return [targetTab];
    });
  }, []);

  return (
    <div className="flex flex-col p-3 sm:p-4">
      {/* Top Header + Unified Multi-Tab Bar */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center mb-3 gap-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {headerLeft}
        </div>

        <div className="w-full xl:w-auto flex flex-wrap items-center gap-2 justify-between xl:justify-end">
          {/* Tab Strip with instant + / check toggles */}
          <nav
            aria-label="Chọn mục hiển thị"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full"
          >
            {tabs.map((tab) => {
              const isOpen = openTabs.includes(tab.id);
              const canRemove = isOpen && openTabs.length > 1;

              return (
                <div
                  key={tab.id}
                  className={`inline-flex items-center rounded-lg border transition-all shrink-0 ${
                    isOpen
                      ? 'bg-primary text-white border-primary shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handlePrimaryTabClick(tab.id)}
                    title={
                      isMultiView
                        ? isOpen
                          ? `Đang hiển thị ${tab.label}${canRemove ? ' (Bấm để ẩn)' : ''}`
                          : `Bấm để mở thêm ${tab.label}`
                        : `Xem ${tab.label}`
                    }
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isMultiView && (
                      <span
                        className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                          isOpen
                            ? 'bg-white text-primary border-white'
                            : 'border-slate-300 bg-slate-50 text-transparent'
                        }`}
                      >
                        <Check size={10} strokeWidth={3} />
                      </span>
                    )}
                    <span className="shrink-0">{tab.icon}</span>
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </button>

                  {/* Quick-add (+) when inactive, or close (×) when multiple tabs are open */}
                  {!isOpen ? (
                    <button
                      type="button"
                      onClick={(e) => handleToggleExtraTab(tab.id, e)}
                      title={`Mở thêm "${tab.label}" để xem cùng lúc`}
                      aria-label={`Mở thêm ${tab.label}`}
                      className="pr-2 pl-1 py-1.5 text-slate-400 hover:text-primary transition-colors border-l border-slate-200/80 cursor-pointer shrink-0"
                    >
                      <Plus size={14} strokeWidth={2.5} />
                    </button>
                  ) : canRemove ? (
                    <button
                      type="button"
                      onClick={(e) => handleToggleExtraTab(tab.id, e)}
                      title={`Đóng "${tab.label}"`}
                      aria-label={`Đóng ${tab.label}`}
                      className="pr-2 pl-1 py-1.5 text-white/80 hover:text-white transition-colors border-l border-white/25 cursor-pointer shrink-0"
                    >
                      <X size={14} strokeWidth={2.5} />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </nav>

          {/* Split View & Layout Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!isMultiView ? (
              <button
                type="button"
                onClick={handleEnableMultiView}
                disabled={tabs.length < 2}
                title="Mở xem nhiều tab cùng lúc (chia cột hoặc xếp dọc)"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:text-primary text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Columns2 size={15} />
                <span>Xem nhiều</span>
              </button>
            ) : (
              <>
                <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={() => setLayout('columns')}
                    title="Hiển thị chia cột cạnh nhau"
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      layout === 'columns'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Columns2 size={14} />
                    <span>Chia cột</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayout('stack')}
                    title="Hiển thị xếp dọc toàn chiều rộng"
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      layout === 'stack'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Rows2 size={14} />
                    <span>Xếp dọc</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleEnableMultiView}
                  title="Thu gọn về chế độ xem 1 tab"
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <Minimize2 size={14} />
                  <span className="hidden sm:inline">1 màn hình</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Unified Pane Container — preserves React keys so adding/removing panes never resets open forms/carts */}
      <div
        className={
          isMultiView
            ? layout === 'columns'
              ? 'grid grid-cols-1 lg:grid-cols-2 gap-3 items-stretch'
              : 'grid grid-cols-1 gap-4'
            : 'block'
        }
      >
        {openTabs.map((tabId, idx) => {
          const tab = tabs.find((t) => t.id === tabId);
          if (!tab) return null;

          const isLastOddInColumns =
            isMultiView &&
            layout === 'columns' &&
            openTabs.length % 2 === 1 &&
            idx === openTabs.length - 1;

          const isCompactPane =
            isMultiView && layout === 'columns' && !isLastOddInColumns;

          return (
            <div
              key={tabId}
              className={
                isMultiView
                  ? `bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col ${
                      isLastOddInColumns ? 'lg:col-span-2' : ''
                    }`
                  : ''
              }
            >
              {isMultiView && (
                <div className="h-10 px-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-primary shrink-0">{tab.icon}</span>
                    <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                      {tab.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => handleMovePaneLeft(tabId)}
                        title="Đưa khung này lên trước"
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
                      >
                        <ArrowLeft size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleFocusSingleTab(tabId)}
                      title={`Chỉ xem "${tab.label}" toàn màn hình`}
                      className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Maximize2 size={13} />
                      <span className="hidden sm:inline">Phóng to</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClosePane(tabId)}
                      title={`Đóng khung "${tab.label}"`}
                      aria-label={`Đóng ${tab.label}`}
                      className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              )}

              <div
                className={
                  isMultiView
                    ? layout === 'columns'
                      ? 'p-3 overflow-x-auto overflow-y-auto flex-1 lg:max-h-[calc(100dvh-200px)]'
                      : 'p-3 overflow-x-auto flex-1'
                    : ''
                }
              >
                {renderTab(tabId, {
                  isCompactPane,
                  switchTab: handleSwitchTabFromChild,
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default MultiTabWorkspace;
