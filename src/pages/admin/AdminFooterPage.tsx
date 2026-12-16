import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { Footer } from '../../components/common/Footer';
import {
  DEFAULT_FOOTER_CONFIG,
  FooterColumnPosition,
  FooterConfig,
  FooterItemType,
  FooterLinkItem,
  FooterSectionConfig,
  FooterSectionKind,
} from '../../types/footer';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  LayoutTemplate,
} from 'lucide-react';

interface AdminFooterPageProps {
  onNavigateTab?: (tab: string, param?: string) => void;
}

const COLUMNS: FooterColumnPosition[] = ['left', 'center', 'right'];
const COLUMN_LABELS: Record<FooterColumnPosition, string> = {
  left: 'Left Column',
  center: 'Center Column',
  right: 'Right Column',
};

const ICON_OPTIONS = [
  'compass',
  'film',
  'tv',
  'zap',
  'search',
  'info',
  'tag',
  'mail',
  'shield',
  'file-text',
  'rotate-ccw',
  'phone',
  'map-pin',
  'globe',
  'external-link',
];

export const AdminFooterPage: React.FC<AdminFooterPageProps> = () => {
  const { showToast, setFooterConfig: setGlobalFooterConfig } = useApp();
  const [config, setConfig] = useState<FooterConfig>(DEFAULT_FOOTER_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.admin
      .getFooterSettings()
      .then((res) => {
        if (active && res?.footerConfig) {
          setConfig(res.footerConfig);
        }
      })
      .catch(() => {
        // Fallback to default config
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await api.admin.saveFooterSettings(config);
      setConfig(res.footerConfig);
      setGlobalFooterConfig(res.footerConfig);
      showToast('Footer settings saved & published live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save footer settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = () => {
    setConfig(JSON.parse(JSON.stringify(DEFAULT_FOOTER_CONFIG)) as FooterConfig);
    showToast('Reset to default footer layout (click Save to publish).', 'info');
  };

  const renormalizeColumnOrders = (sections: FooterSectionConfig[]): FooterSectionConfig[] => {
    const out = [...sections];
    for (const col of COLUMNS) {
      const colSections = out
        .filter((s) => s.column === col)
        .sort((a, b) => a.order - b.order);
      colSections.forEach((sec, idx) => {
        sec.order = idx;
      });
    }
    return out;
  };

  const updateSection = (sectionId: string, patch: Partial<FooterSectionConfig>) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, ...patch } : s)),
    }));
  };

  const moveSectionVertical = (sectionId: string, dir: -1 | 1) => {
    setConfig((prev) => {
      const target = prev.sections.find((s) => s.id === sectionId);
      if (!target) return prev;
      const peers = prev.sections
        .filter((s) => s.column === target.column)
        .sort((a, b) => a.order - b.order);
      const idx = peers.findIndex((s) => s.id === sectionId);
      const swapIdx = idx + dir;
      if (idx < 0 || swapIdx < 0 || swapIdx >= peers.length) return prev;
      const reordered = [...peers];
      const [removed] = reordered.splice(idx, 1);
      reordered.splice(swapIdx, 0, removed);
      const orderMap = new Map(reordered.map((s, i) => [s.id, i]));
      return {
        ...prev,
        sections: prev.sections.map((s) =>
          orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s
        ),
      };
    });
  };

  const moveSectionHorizontal = (sectionId: string, dir: -1 | 1) => {
    setConfig((prev) => {
      const target = prev.sections.find((s) => s.id === sectionId);
      if (!target) return prev;
      const colIdx = COLUMNS.indexOf(target.column);
      const nextColIdx = colIdx + dir;
      if (nextColIdx < 0 || nextColIdx >= COLUMNS.length) return prev;
      const nextCol = COLUMNS[nextColIdx];
      const nextOrder = prev.sections.filter((s) => s.column === nextCol).length;
      const updated = prev.sections.map((s) =>
        s.id === sectionId ? { ...s, column: nextCol, order: nextOrder } : s
      );
      return {
        ...prev,
        sections: renormalizeColumnOrders(updated),
      };
    });
  };

  const deleteSection = (sectionId: string) => {
    setConfig((prev) => ({
      ...prev,
      sections: renormalizeColumnOrders(prev.sections.filter((s) => s.id !== sectionId)),
    }));
  };

  const addSection = (kind: FooterSectionKind = 'links') => {
    const id = `section-${Date.now()}`;
    setConfig((prev) => ({
      ...prev,
      sections: [
        ...prev.sections,
        {
          id,
          kind,
          title: kind === 'support' ? 'New Info Box' : 'New Link Box',
          visible: true,
          column: 'right',
          order: prev.sections.filter((s) => s.column === 'right').length,
          items: [
            {
              id: `item-${Date.now()}`,
              label: 'New Link',
              href: '/about',
              tab: 'about',
              icon: 'globe',
              itemType: 'link',
              visible: true,
              order: 0,
            },
          ],
        },
      ],
    }));
  };

  const addItemToSection = (sectionId: string) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => {
        if (s.id !== sectionId) return s;
        const nextOrder = s.items.length;
        return {
          ...s,
          items: [
            ...s.items,
            {
              id: `item-${Date.now()}-${nextOrder}`,
              label: 'New Link',
              href: '/',
              tab: '',
              icon: 'globe',
              itemType: 'link',
              visible: true,
              order: nextOrder,
            },
          ],
        };
      }),
    }));
  };

  const updateItem = (sectionId: string, itemId: string, patch: Partial<FooterLinkItem>) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id !== sectionId
          ? s
          : {
              ...s,
              items: s.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
            }
      ),
    }));
  };

  const deleteItem = (sectionId: string, itemId: string) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s) =>
        s.id !== sectionId
          ? s
          : {
              ...s,
              items: s.items
                .filter((it) => it.id !== itemId)
                .map((it, idx) => ({ ...it, order: idx })),
            }
      ),
    }));
  };

  const moveItemVertical = (sectionId: string, itemId: string, dir: -1 | 1) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => {
        if (s.id !== sectionId) return s;
        const sorted = [...s.items].sort((a, b) => a.order - b.order);
        const idx = sorted.findIndex((it) => it.id === itemId);
        const swapIdx = idx + dir;
        if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return s;
        const [removed] = sorted.splice(idx, 1);
        sorted.splice(swapIdx, 0, removed);
        return {
          ...s,
          items: sorted.map((it, i) => ({ ...it, order: i })),
        };
      }),
    }));
  };

  const moveItemBetweenColumns = (sectionId: string, itemId: string, dir: -1 | 1) => {
    setConfig((prev) => {
      const srcSection = prev.sections.find((s) => s.id === sectionId);
      if (!srcSection) return prev;
      const itemToMove = srcSection.items.find((it) => it.id === itemId);
      if (!itemToMove) return prev;

      const srcColIdx = COLUMNS.indexOf(srcSection.column);
      const targetColIdx = srcColIdx + dir;
      if (targetColIdx < 0 || targetColIdx >= COLUMNS.length) return prev;
      const targetCol = COLUMNS[targetColIdx];

      let destSection = prev.sections
        .filter((s) => s.column === targetCol && s.kind !== 'brand')
        .sort((a, b) => a.order - b.order)[0];

      const updatedSections = prev.sections.map((s) => {
        if (s.id === srcSection.id) {
          return {
            ...s,
            items: s.items
              .filter((it) => it.id !== itemId)
              .map((it, idx) => ({ ...it, order: idx })),
          };
        }
        return s;
      });

      if (!destSection) {
        const newSection: FooterSectionConfig = {
          id: `section-${Date.now()}`,
          kind: 'links',
          title: `${COLUMN_LABELS[targetCol]} Links`,
          visible: true,
          column: targetCol,
          order: updatedSections.filter((s) => s.column === targetCol).length,
          items: [{ ...itemToMove, order: 0 }],
        };
        return { ...prev, sections: [...updatedSections, newSection] };
      }

      return {
        ...prev,
        sections: updatedSections.map((s) =>
          s.id === destSection.id
            ? {
                ...s,
                items: [...s.items, { ...itemToMove, order: s.items.length }],
              }
            : s
        ),
      };
    });
  };

  const cardStyle: React.CSSProperties = {
    backgroundColor: 'rgba(18, 18, 26, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    borderRadius: '14px',
    padding: '18px',
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '8px 10px',
    borderRadius: '8px',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    color: '#FFFFFF',
    fontSize: '13px',
    outline: 'none',
    boxSizing: 'border-box',
  };

  const iconBtnStyle: React.CSSProperties = {
    padding: '5px 7px',
    borderRadius: '7px',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    border: '1px solid rgba(255, 255, 255, 0.12)',
    color: '#E5E7EB',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
  };

  if (loading) {
    return (
      <div style={{ padding: '48px 20px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', color: '#9CA3AF' }}>
        <Loader2 size={20} className="animate-spin" />
        <span>Loading Footer Manager…</span>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1280px', margin: '0 auto' }}>
      {/* Header Actions */}
      <div
        style={{
          ...cardStyle,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '11px',
              backgroundColor: 'rgba(245, 166, 35, 0.15)',
              border: '1px solid rgba(245, 166, 35, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#F5A623',
            }}
          >
            <LayoutTemplate size={20} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: '#FFFFFF' }}>
              Footer Manager
            </h1>
            <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#9CA3AF' }}>
              Add, edit, hide, delete, and move footer sections &amp; links (Up/Down &amp; Left/Right). Home Page only.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={() => addSection('links')}
            style={{
              padding: '9px 14px',
              borderRadius: '9px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Plus size={15} />
            <span>Add Box</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefault}
            style={{
              padding: '9px 14px',
              borderRadius: '9px',
              backgroundColor: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#D1D5DB',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RotateCcw size={14} />
            <span>Reset Default</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            style={{
              padding: '10px 18px',
              borderRadius: '9px',
              backgroundColor: '#F5A623',
              border: 'none',
              color: '#09090b',
              fontSize: '13.5px',
              fontWeight: 800,
              cursor: saving ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
            }}
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            <span>{saving ? 'Saving…' : 'Save Footer Settings'}</span>
          </button>
        </div>
      </div>

      {/* Global Footer & Copyright Bar Controls */}
      <div style={{ ...cardStyle, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF' }}>
            <input
              type="checkbox"
              checked={config.visible}
              onChange={(e) => setConfig((prev) => ({ ...prev, visible: e.target.checked }))}
            />
            <span>Show Footer on Home Page</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontSize: '13.5px', fontWeight: 700, color: '#FFFFFF' }}>
            <input
              type="checkbox"
              checked={config.showCopyright}
              onChange={(e) => setConfig((prev) => ({ ...prev, showCopyright: e.target.checked }))}
            />
            <span>Show Bottom Copyright Bar</span>
          </label>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#9CA3AF', marginBottom: '5px' }}>
            COPYRIGHT TEXT (uses {'{year}'})
          </label>
          <input
            type="text"
            value={config.copyrightText}
            onChange={(e) => setConfig((prev) => ({ ...prev, copyrightText: e.target.value }))}
            style={inputStyle}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#9CA3AF', marginBottom: '5px' }}>
            RIGHT LOCATION TEXT
          </label>
          <input
            type="text"
            value={config.locationText}
            onChange={(e) => setConfig((prev) => ({ ...prev, locationText: e.target.value }))}
            style={inputStyle}
          />
        </div>
      </div>

      {/* 3-Column Visual Layout Editor */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px', alignItems: 'start' }}>
        {COLUMNS.map((colKey, colIdx) => {
          const colSections = config.sections
            .filter((s) => s.column === colKey)
            .sort((a, b) => a.order - b.order);

          return (
            <div
              key={colKey}
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px dashed rgba(255, 255, 255, 0.14)',
                borderRadius: '14px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '12px', fontWeight: 800, color: '#F5A623', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  {COLUMN_LABELS[colKey]} ({colSections.length})
                </span>
              </div>

              {colSections.length === 0 ? (
                <div style={{ padding: '24px 12px', textAlign: 'center', color: '#6B7280', fontSize: '12.5px' }}>
                  No boxes in {COLUMN_LABELS[colKey]}. Use ← / → on any box to move it here.
                </div>
              ) : (
                colSections.map((section, secIdx) => (
                  <div
                    key={section.id}
                    style={{
                      ...cardStyle,
                      padding: '14px',
                      opacity: section.visible ? 1 : 0.55,
                      borderColor: section.visible ? 'rgba(255, 255, 255, 0.14)' : 'rgba(244, 63, 94, 0.3)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    {/* Section Controls Header */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>
                        {section.kind === 'brand' ? 'Brand Logo Box' : section.kind === 'support' ? 'Support Box' : 'Link Box'}
                      </span>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          title="Move Left Column"
                          disabled={colIdx === 0}
                          onClick={() => moveSectionHorizontal(section.id, -1)}
                          style={{ ...iconBtnStyle, opacity: colIdx === 0 ? 0.35 : 1 }}
                        >
                          <ArrowLeft size={13} />
                        </button>
                        <button
                          type="button"
                          title="Move Right Column"
                          disabled={colIdx === COLUMNS.length - 1}
                          onClick={() => moveSectionHorizontal(section.id, 1)}
                          style={{ ...iconBtnStyle, opacity: colIdx === COLUMNS.length - 1 ? 0.35 : 1 }}
                        >
                          <ArrowRight size={13} />
                        </button>
                        <button
                          type="button"
                          title="Move Up"
                          disabled={secIdx === 0}
                          onClick={() => moveSectionVertical(section.id, -1)}
                          style={{ ...iconBtnStyle, opacity: secIdx === 0 ? 0.35 : 1 }}
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          title="Move Down"
                          disabled={secIdx === colSections.length - 1}
                          onClick={() => moveSectionVertical(section.id, 1)}
                          style={{ ...iconBtnStyle, opacity: secIdx === colSections.length - 1 ? 0.35 : 1 }}
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          title={section.visible ? 'Hide Section' : 'Show Section'}
                          onClick={() => updateSection(section.id, { visible: !section.visible })}
                          style={{
                            ...iconBtnStyle,
                            color: section.visible ? '#10B981' : '#F43F5E',
                          }}
                        >
                          {section.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                        </button>
                        {section.kind !== 'brand' && (
                          <button
                            type="button"
                            title="Delete Section"
                            onClick={() => deleteSection(section.id)}
                            style={{ ...iconBtnStyle, color: '#F87171' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {section.kind === 'brand' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ fontSize: '12.5px', color: '#D1D5DB' }}>
                          Centered <strong>FLOPSHOW</strong> Logo (no tagline by default).
                        </div>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: '#E5E7EB', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={Boolean(section.showTagline)}
                            onChange={(e) => updateSection(section.id, { showTagline: e.target.checked })}
                          />
                          <span>Show optional tagline under logo</span>
                        </label>
                        {section.showTagline && (
                          <input
                            type="text"
                            placeholder="Optional tagline"
                            value={section.tagline || ''}
                            onChange={(e) => updateSection(section.id, { tagline: e.target.value })}
                            style={inputStyle}
                          />
                        )}
                      </div>
                    ) : (
                      <>
                        <input
                          type="text"
                          value={section.title}
                          placeholder="Section Title"
                          onChange={(e) => updateSection(section.id, { title: e.target.value })}
                          style={{ ...inputStyle, fontWeight: 700 }}
                        />

                        {/* Items in Section */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          {[...section.items]
                            .sort((a, b) => a.order - b.order)
                            .map((item, itemIdx, arr) => (
                              <div
                                key={item.id}
                                style={{
                                  padding: '9px',
                                  borderRadius: '10px',
                                  backgroundColor: 'rgba(255, 255, 255, 0.03)',
                                  border: '1px solid rgba(255, 255, 255, 0.08)',
                                  opacity: item.visible ? 1 : 0.5,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '6px',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                  <input
                                    type="text"
                                    value={item.label}
                                    placeholder="Link label"
                                    onChange={(e) => updateItem(section.id, item.id, { label: e.target.value })}
                                    style={{ ...inputStyle, flex: 1, fontWeight: 600 }}
                                  />
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                    <button
                                      type="button"
                                      title="Move Item to Left Column"
                                      disabled={colIdx === 0}
                                      onClick={() => moveItemBetweenColumns(section.id, item.id, -1)}
                                      style={{ ...iconBtnStyle, opacity: colIdx === 0 ? 0.35 : 1 }}
                                    >
                                      <ArrowLeft size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      title="Move Item to Right Column"
                                      disabled={colIdx === COLUMNS.length - 1}
                                      onClick={() => moveItemBetweenColumns(section.id, item.id, 1)}
                                      style={{ ...iconBtnStyle, opacity: colIdx === COLUMNS.length - 1 ? 0.35 : 1 }}
                                    >
                                      <ArrowRight size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      title="Move Item Up"
                                      disabled={itemIdx === 0}
                                      onClick={() => moveItemVertical(section.id, item.id, -1)}
                                      style={{ ...iconBtnStyle, opacity: itemIdx === 0 ? 0.35 : 1 }}
                                    >
                                      <ArrowUp size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      title="Move Item Down"
                                      disabled={itemIdx === arr.length - 1}
                                      onClick={() => moveItemVertical(section.id, item.id, 1)}
                                      style={{ ...iconBtnStyle, opacity: itemIdx === arr.length - 1 ? 0.35 : 1 }}
                                    >
                                      <ArrowDown size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      title={item.visible ? 'Hide Link' : 'Show Link'}
                                      onClick={() => updateItem(section.id, item.id, { visible: !item.visible })}
                                      style={{ ...iconBtnStyle, color: item.visible ? '#10B981' : '#F43F5E' }}
                                    >
                                      {item.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                                    </button>
                                    <button
                                      type="button"
                                      title="Delete Link"
                                      onClick={() => deleteItem(section.id, item.id)}
                                      style={{ ...iconBtnStyle, color: '#F87171' }}
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px 96px', gap: '6px' }}>
                                  <input
                                    type="text"
                                    value={item.href}
                                    placeholder="/path or https://..."
                                    onChange={(e) => updateItem(section.id, item.id, { href: e.target.value })}
                                    style={inputStyle}
                                  />
                                  <select
                                    value={item.itemType || 'link'}
                                    onChange={(e) =>
                                      updateItem(section.id, item.id, {
                                        itemType: e.target.value as FooterItemType,
                                      })
                                    }
                                    style={inputStyle}
                                  >
                                    <option value="link">Link</option>
                                    <option value="email">Email</option>
                                    <option value="phone">Phone</option>
                                    <option value="text">Text</option>
                                  </select>
                                  <select
                                    value={item.icon || 'globe'}
                                    onChange={(e) => updateItem(section.id, item.id, { icon: e.target.value })}
                                    style={inputStyle}
                                  >
                                    {ICON_OPTIONS.map((ic) => (
                                      <option key={ic} value={ic}>
                                        {ic}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => addItemToSection(section.id)}
                          style={{
                            padding: '7px 10px',
                            borderRadius: '8px',
                            backgroundColor: 'rgba(245, 166, 35, 0.12)',
                            border: '1px solid rgba(245, 166, 35, 0.3)',
                            color: '#F5A623',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '5px',
                          }}
                        >
                          <Plus size={13} />
                          <span>Add Link / Item</span>
                        </button>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          );
        })}
      </div>

      {/* Live Preview */}
      <div style={cardStyle}>
        <div style={{ fontSize: '12px', fontWeight: 800, color: '#F5A623', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '12px' }}>
          Live Footer Preview
        </div>
        <div style={{ borderRadius: '12px', overflow: 'hidden', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <Footer configOverride={config} />
        </div>
      </div>
    </div>
  );
};
