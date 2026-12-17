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
  type LucideProps,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  BottomNavIconName,
  BottomNavItemConfig,
  DEFAULT_BOTTOM_NAV,
} from '../../utils/customizationConfig';
import {
  adminBadgeStyle,
  adminCardStyle,
  adminHeaderWrapStyle,
  adminIconBtnStyle,
  adminInnerCardStyle,
  adminInputStyle,
  adminLabelStyle,
  adminOptionStyle,
  adminPrimaryBtnStyle,
  adminSecondaryBtnStyle,
  adminSelectStyle,
} from './adminUiStyles';

const ICON_OPTIONS: Array<{ name: BottomNavIconName; Icon: React.ComponentType<LucideProps> }> = [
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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="animate-spin" color="#F5C518" />
        <span>Loading Bottom Navbar Manager...</span>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1080px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>MOBILE NAVIGATION</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Navigation size={24} color="#F5C518" />
            <span>Bottom Navbar Manager</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Customize labels, icons, destinations, visibility, and order of mobile Bottom Navbar tabs (cleanly spaced for 3–6 items).
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <button type="button" onClick={resetDefault} style={adminSecondaryBtnStyle(false)}>
            <RotateCcw size={14} />
            <span>Reset Default</span>
          </button>
          <button type="button" onClick={addCustomItem} style={adminSecondaryBtnStyle(true, '#34D399')}>
            <Plus size={15} />
            <span>Add Tab Item</span>
          </button>
          <button type="button" onClick={handleSave} disabled={saving} style={adminPrimaryBtnStyle(saving)}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{saving ? 'Saving...' : 'Save Navbar Live'}</span>
          </button>
        </div>
      </div>

      {/* Live Preview */}
      <div style={adminCardStyle}>
        <div style={{ ...adminLabelStyle, marginBottom: '12px' }}>
          Live Mobile Navbar Preview ({visibleItems.length} active tabs)
        </div>
        <div
          style={{
            maxWidth: '460px',
            margin: '0 auto',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            backgroundColor: '#07070A',
            padding: '10px 8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-around',
          }}
        >
          {visibleItems.map((it, i) => {
            const Icon = getIconComp(it.icon);
            const isHighlighted = i === 1;
            return (
              <div
                key={it.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 8px',
                  color: isHighlighted ? '#F5C518' : '#9CA3AF',
                }}
              >
                <Icon size={17} />
                <span style={{ fontSize: '10.5px', fontWeight: 700, maxWidth: '68px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {it.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Items Editor */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {items.map((item, idx) => {
          const PreviewIcon = getIconComp(item.icon);
          return (
            <div key={item.id} style={adminInnerCardStyle(item.visible)}>
              <div style={adminHeaderWrapStyle}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(245, 197, 24, 0.15)',
                      color: '#F5C518',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <PreviewIcon size={18} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '14.5px', fontWeight: 800, color: '#FFFFFF' }}>{item.label}</span>
                      <span style={adminBadgeStyle('neutral')}>
                        {item.type === 'drawer' ? 'Hamburger Drawer' : item.route}
                      </span>
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '2px' }}>Position #{idx + 1}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button type="button" onClick={() => moveItem(idx, -1)} disabled={idx === 0} style={adminIconBtnStyle(idx === 0)}>
                    <ArrowUp size={15} />
                  </button>
                  <button type="button" onClick={() => moveItem(idx, 1)} disabled={idx === items.length - 1} style={adminIconBtnStyle(idx === items.length - 1)}>
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateItem(item.id, { visible: !item.visible })}
                    style={adminSecondaryBtnStyle(item.visible, '#34D399')}
                  >
                    {item.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                    <span>{item.visible ? 'Visible' : 'Hidden'}</span>
                  </button>
                  {item.isCustom && (
                    <button
                      type="button"
                      onClick={() => deleteCustomItem(item.id)}
                      style={{
                        ...adminIconBtnStyle(false),
                        color: '#FDA4AF',
                        backgroundColor: 'rgba(244, 63, 94, 0.12)',
                        borderColor: 'rgba(244, 63, 94, 0.3)',
                      }}
                      title="Delete custom tab"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: '12px',
                  marginTop: '14px',
                  paddingTop: '14px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                <div>
                  <label style={adminLabelStyle}>Tab Label</label>
                  <input
                    type="text"
                    value={item.label}
                    onChange={(e) => updateItem(item.id, { label: e.target.value })}
                    style={adminInputStyle}
                  />
                </div>

                <div>
                  <label style={adminLabelStyle}>Icon</label>
                  <select
                    value={item.icon}
                    onChange={(e) => updateItem(item.id, { icon: e.target.value as BottomNavIconName })}
                    style={adminSelectStyle}
                  >
                    {ICON_OPTIONS.map((opt) => (
                      <option key={opt.name} value={opt.name} style={adminOptionStyle}>
                        {opt.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={adminLabelStyle}>Destination Route / Action</label>
                  {item.type === 'drawer' ? (
                    <input
                      type="text"
                      disabled
                      value="Opens Hamburger Menu Drawer"
                      style={{ ...adminInputStyle, color: '#9CA3AF', opacity: 0.7 }}
                    />
                  ) : (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <select
                        value={ROUTE_PRESETS.some((r) => r.value === item.route) ? item.route : '__custom'}
                        onChange={(e) => {
                          if (e.target.value !== '__custom') {
                            updateItem(item.id, { route: e.target.value });
                          }
                        }}
                        style={{ ...adminSelectStyle, width: '55%' }}
                      >
                        {ROUTE_PRESETS.map((rp) => (
                          <option key={rp.value} value={rp.value} style={adminOptionStyle}>
                            {rp.label}
                          </option>
                        ))}
                        <option value="__custom" style={adminOptionStyle}>Custom</option>
                      </select>
                      <input
                        type="text"
                        value={item.route}
                        onChange={(e) => updateItem(item.id, { route: e.target.value })}
                        placeholder="route"
                        style={{ ...adminInputStyle, width: '45%' }}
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
