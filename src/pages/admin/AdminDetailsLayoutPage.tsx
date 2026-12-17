import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  LayoutList,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  DEFAULT_DETAILS_LAYOUT,
  DetailsLayoutBlock,
} from '../../utils/customizationConfig';
import {
  adminBadgeStyle,
  adminHeaderWrapStyle,
  adminIconBtnStyle,
  adminInnerCardStyle,
  adminInputStyle,
  adminLabelStyle,
  adminPrimaryBtnStyle,
  adminSecondaryBtnStyle,
} from './adminUiStyles';

export const AdminDetailsLayoutPage: React.FC = () => {
  const { showToast } = useApp();
  const [blocks, setBlocks] = useState<DetailsLayoutBlock[]>(DEFAULT_DETAILS_LAYOUT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.admin
      .getDetailsLayout()
      .then((res) => {
        if (active && Array.isArray(res?.layout) && res.layout.length > 0) {
          setBlocks([...res.layout].sort((a, b) => a.order - b.order));
        }
      })
      .catch((err: any) => {
        showToast(err?.message || 'Failed to load Details Page layout.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const reindex = (list: DetailsLayoutBlock[]): DetailsLayoutBlock[] =>
    list.map((item, idx) => ({ ...item, order: idx + 1 }));

  const moveBlock = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    setBlocks(reindex(next));
  };

  const updateBlock = (id: string, patch: Partial<DetailsLayoutBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const addCustomBlock = () => {
    const id = `custom_${Date.now().toString(36)}`;
    const newBlock: DetailsLayoutBlock = {
      id,
      type: 'custom',
      label: 'Custom Highlight Block',
      heading: 'Limited Time VIP Benefit',
      bodyText: 'Upgrade to a Watch Pass or Monthly VIP for zero ads and instant HD streaming across devices.',
      buttonLabel: 'Explore All Plans',
      buttonUrl: '/plans',
      visible: true,
      order: blocks.length + 1,
      isCustom: true,
    };
    setBlocks((prev) => reindex([...prev, newBlock]));
  };

  const deleteCustomBlock = (id: string) => {
    setBlocks((prev) => reindex(prev.filter((b) => !(b.id === id && (b.isCustom || b.type === 'custom')))));
  };

  const resetDefault = () => {
    setBlocks(DEFAULT_DETAILS_LAYOUT.map((b, i) => ({ ...b, order: i + 1 })));
    showToast('Reset to default Details Page layout. Click Save to apply live.', 'info');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = reindex(blocks);
      const res = await api.admin.updateDetailsLayout(payload);
      if (Array.isArray(res?.layout)) {
        setBlocks([...res.layout].sort((a, b) => a.order - b.order));
      }
      showToast(res?.message || 'Details Page layout saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save Details Page layout.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="animate-spin" color="#F5C518" />
        <span>Loading Details Page Layout...</span>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1080px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>PAGE BUILDER</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <LayoutList size={24} color="#F5C518" />
            <span>Details Page Layout Manager</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Reorder, rename headings, hide/show blocks, or insert custom promo/info banners on every Movie &amp; Series details page.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <button type="button" onClick={resetDefault} style={adminSecondaryBtnStyle(false)}>
            <RotateCcw size={14} />
            <span>Reset Default</span>
          </button>
          <button type="button" onClick={addCustomBlock} style={adminSecondaryBtnStyle(true, '#34D399')}>
            <Plus size={15} />
            <span>Add Custom Block</span>
          </button>
          <button type="button" onClick={handleSave} disabled={saving} style={adminPrimaryBtnStyle(saving)}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{saving ? 'Saving...' : 'Save Layout Live'}</span>
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {blocks.map((block, index) => {
          const isCustom = Boolean(block.isCustom || block.type === 'custom');
          const isPlayer = block.type === 'hero_player';
          return (
            <div key={block.id} style={adminInnerCardStyle(block.visible)}>
              <div style={adminHeaderWrapStyle}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      color: '#F5C518',
                      fontSize: '12px',
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {index + 1}
                  </span>
                  <span style={{ fontSize: '14.5px', fontWeight: 800, color: '#FFFFFF' }}>{block.label}</span>
                  <span style={adminBadgeStyle('neutral')}>{block.type.toUpperCase()}</span>
                  {isPlayer && <span style={adminBadgeStyle('amber')}>Sticky Video Stage</span>}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => moveBlock(index, -1)}
                    disabled={index === 0}
                    style={adminIconBtnStyle(index === 0)}
                    title="Move Up"
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveBlock(index, 1)}
                    disabled={index === blocks.length - 1}
                    style={adminIconBtnStyle(index === blocks.length - 1)}
                    title="Move Down"
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    disabled={isPlayer}
                    onClick={() => updateBlock(block.id, { visible: !block.visible })}
                    style={{
                      ...adminSecondaryBtnStyle(block.visible && !isPlayer, '#34D399'),
                      opacity: isPlayer ? 0.45 : 1,
                      cursor: isPlayer ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {block.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                    <span>{block.visible ? 'Visible' : 'Hidden'}</span>
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => deleteCustomBlock(block.id)}
                      style={{
                        ...adminIconBtnStyle(false),
                        color: '#FDA4AF',
                        backgroundColor: 'rgba(244, 63, 94, 0.12)',
                        borderColor: 'rgba(244, 63, 94, 0.3)',
                      }}
                      title="Delete custom block"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: '12px',
                  marginTop: '14px',
                  paddingTop: '14px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                }}
              >
                <div>
                  <label style={adminLabelStyle}>Admin Block Label</label>
                  <input
                    type="text"
                    value={block.label}
                    onChange={(e) => updateBlock(block.id, { label: e.target.value })}
                    style={adminInputStyle}
                  />
                </div>
                <div>
                  <label style={adminLabelStyle}>Section Heading Override</label>
                  <input
                    type="text"
                    value={block.heading || ''}
                    placeholder="Default heading"
                    onChange={(e) => updateBlock(block.id, { heading: e.target.value })}
                    style={adminInputStyle}
                  />
                </div>

                {isCustom && (
                  <>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <label style={adminLabelStyle}>Custom Banner Body Text</label>
                      <textarea
                        rows={2}
                        value={block.bodyText || ''}
                        onChange={(e) => updateBlock(block.id, { bodyText: e.target.value })}
                        style={{ ...adminInputStyle, resize: 'vertical' }}
                      />
                    </div>
                    <div>
                      <label style={adminLabelStyle}>CTA Button Label (Optional)</label>
                      <input
                        type="text"
                        value={block.buttonLabel || ''}
                        placeholder="e.g. Upgrade Now"
                        onChange={(e) => updateBlock(block.id, { buttonLabel: e.target.value })}
                        style={adminInputStyle}
                      />
                    </div>
                    <div>
                      <label style={adminLabelStyle}>CTA Route / URL (e.g. /plans or /requests)</label>
                      <input
                        type="text"
                        value={block.buttonUrl || ''}
                        placeholder="/plans"
                        onChange={(e) => updateBlock(block.id, { buttonUrl: e.target.value })}
                        style={adminInputStyle}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
