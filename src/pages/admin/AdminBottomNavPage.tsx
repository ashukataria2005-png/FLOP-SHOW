import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Compass,
  Crown,
  Eye,
  EyeOff,
  Film,
  Gift,
  Home,
  Loader2,
  Menu,
  MessageSquarePlus,
  Navigation,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Tv,
  User,
  Zap,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  BottomNavIconName,
  BottomNavItemConfig,
  DEFAULT_BOTTOM_NAV,
} from '../../utils/customizationConfig';

const ICON_OPTIONS: Array<{ name: BottomNavIconName; Icon: React.ComponentType<{ className?: string }> }> = [
  { name: 'Menu', Icon: Menu },
  { name: 'Compass', Icon: Compass },
  { name: 'Home', Icon: Home },
  { name: 'Search', Icon: Search },
  { name: 'Film', Icon: Film },
  { name: 'Tv', Icon: Tv },
  { name: 'Crown', Icon: Crown },
  { name: 'Bookmark', Icon: Bookmark },
  { name: 'User', Icon: User },
  { name: 'Gift', Icon: Gift },
  { name: 'Sparkles', Icon: Sparkles },
  { name: 'MessageSquarePlus', Icon: MessageSquarePlus },
  { name: 'Zap', Icon: Zap },
];

const ROUTE_PRESETS = [
  { label: 'Discover (Home)', value: 'discover' },
  { label: 'All Plans', value: 'plans' },
  { label: 'My Library', value: 'library' },
  { label: 'Profile', value: 'profile' },
  { label: 'Search', value: 'search' },
  { label: 'Request Movie/Series', value: 'requests' },
  { label: 'Movies', value: 'movies' },
  { label: 'Web Series', value: 'series' },
  { label: 'Free to Watch', value: 'free' },
];

const getIconComp = (name: BottomNavIconName) =>
  ICON_OPTIONS.find((o) => o.name === name)?.Icon || Compass;

export const AdminBottomNavPage: React.FC = () => {
  const { showToast } = useApp();
  const [items, setItems] = useState<BottomNavItemConfig[]>(DEFAULT_BOTTOM_NAV);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.admin
      .getBottomNav()
      .then((res) => {
        if (active && Array.isArray(res?.items) && res.items.length > 0) {
          setItems([...res.items].sort((a, b) => a.order - b.order));
        }
      })
      .catch((err: any) => {
        showToast(err?.message || 'Failed to load Bottom Navbar config.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const reindex = (list: BottomNavItemConfig[]) =>
    list.map((item, idx) => ({ ...item, order: idx + 1 }));

  const moveItem = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= items.length) return;
    const copy = [...items];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    setItems(reindex(copy));
  };

  const updateItem = (id: string, patch: Partial<BottomNavItemConfig>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const addCustomItem = () => {
    const newItem: BottomNavItemConfig = {
      id: `nav-custom-${Date.now().toString(36)}`,
      type: 'route',
      label: 'Requests',
      route: 'requests',
      icon: 'MessageSquarePlus',
      visible: true,
      order: items.length + 1,
      isCustom: true,
    };
    setItems((prev) => reindex([...prev, newItem]));
  };

  const deleteCustomItem = (id: string) => {
    setItems((prev) => reindex(prev.filter((it) => !(it.id === id && it.isCustom))));
  };

  const resetDefault = () => {
    setItems(DEFAULT_BOTTOM_NAV.map((it, idx) => ({ ...it, order: idx + 1 })));
    showToast('Reset to default 5 bottom bar items. Save to apply.', 'info');
  };

  const handleSave = async () => {
    const visibleCount = items.filter((i) => i.visible).length;
    if (visibleCount === 0) {
      showToast('Keep at least 1 Bottom Navbar item visible.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = reindex(items);
      const res = await api.admin.updateBottomNav(payload);
      if (Array.isArray(res?.items)) {
        setItems([...res.items].sort((a, b) => a.order - b.order));
      }
      showToast(res?.message || 'Bottom Navbar saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save Bottom Navbar.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const visibleItems = items.filter((i) => i.visible);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-white/60 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
        Loading Bottom Navbar Manager...
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Navigation className="w-6 h-6 text-amber-400" />
            Bottom Navbar Manager
          </h1>
          <p className="text-sm text-white/60 mt-1">
            Customize labels, icons, destinations, visibility, and order of mobile Bottom Navbar tabs (cleanly spaced for 3–6 items).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={resetDefault}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white/80"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>
          <button
            type="button"
            onClick={addCustomItem}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300"
          >
            <Plus className="w-4 h-4" />
            Add Tab Item
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm transition-colors disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving...' : 'Save Navbar Live'}
          </button>
        </div>
      </div>

      {/* Live Preview */}
      <div className="rounded-2xl border border-white/10 bg-[#12121a] p-5">
        <div className="text-xs font-semibold uppercase tracking-wider text-white/45 mb-3">
          Live Mobile Navbar Preview ({visibleItems.length} active tabs)
        </div>
        <div className="max-w-md mx-auto rounded-2xl border border-white/15 bg-black/95 px-2 py-2 flex items-center justify-around">
          {visibleItems.map((it, i) => {
            const Icon = getIconComp(it.icon);
            return (
              <div
                key={it.id}
                className={`flex flex-col items-center gap-1 px-2 py-1 ${
                  i === 1 ? 'text-amber-400' : 'text-white/60'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] font-semibold truncate max-w-[64px]">{it.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Items Editor */}
      <div className="space-y-3">
        {items.map((item, idx) => {
          const PreviewIcon = getIconComp(item.icon);
          return (
            <div
              key={item.id}
              className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                item.visible
                  ? 'border-white/15 bg-[#12121a]'
                  : 'border-white/5 bg-[#0c0c12] opacity-65'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
                    <PreviewIcon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-2">
                      {item.label}
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-white/10 text-white/60">
                        {item.type === 'drawer' ? 'Hamburger Drawer' : item.route}
                      </span>
                    </div>
                    <div className="text-xs text-white/45">Position #{idx + 1}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => moveItem(idx, -1)}
                    disabled={idx === 0}
                    className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/75 disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(idx, 1)}
                    disabled={idx === items.length - 1}
                    className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/75 disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateItem(item.id, { visible: !item.visible })}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      item.visible
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-white/55'
                    }`}
                  >
                    {item.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    {item.visible ? 'Visible' : 'Hidden'}
                  </button>
                  {item.isCustom && (
                    <button
                      type="button"
                      onClick={() => deleteCustomItem(item.id)}
                      className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/15"
                      title="Delete custom tab"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4 pt-3 border-t border-white/10">
                <div>
                  <label className="block text-[11px] font-semibold text-white/50 mb-1">
                    Tab Label
                  </label>
                  <input
                    type="text"
                    value={item.label}
                    onChange={(e) => updateItem(item.id, { label: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-white/50 mb-1">
                    Icon
                  </label>
                  <select
                    value={item.icon}
                    onChange={(e) => updateItem(item.id, { icon: e.target.value as BottomNavIconName })}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                  >
                    {ICON_OPTIONS.map((opt) => (
                      <option key={opt.name} value={opt.name}>
                        {opt.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-white/50 mb-1">
                    Destination Route / Action
                  </label>
                  {item.type === 'drawer' ? (
                    <input
                      type="text"
                      disabled
                      value="Opens Hamburger Menu Drawer"
                      className="w-full px-3 py-2 rounded-xl bg-black/30 border border-white/10 text-xs text-white/50"
                    />
                  ) : (
                    <div className="flex gap-1.5">
                      <select
                        value={ROUTE_PRESETS.some((r) => r.value === item.route) ? item.route : '__custom'}
                        onChange={(e) => {
                          if (e.target.value !== '__custom') {
                            updateItem(item.id, { route: e.target.value });
                          }
                        }}
                        className="w-1/2 px-2.5 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                      >
                        {ROUTE_PRESETS.map((rp) => (
                          <option key={rp.value} value={rp.value}>
                            {rp.label}
                          </option>
                        ))}
                        <option value="__custom">Custom</option>
                      </select>
                      <input
                        type="text"
                        value={item.route}
                        onChange={(e) => updateItem(item.id, { route: e.target.value })}
                        placeholder="route"
                        className="w-1/2 px-2.5 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
