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
      <div className="flex items-center justify-center py-24 text-white/60 gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
        Loading Details Page Layout...
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <LayoutList className="w-6 h-6 text-amber-400" />
            Details Page Layout Manager
          </h1>
          <p className="text-sm text-white/60 mt-1">
            Reorder, rename headings, hide/show blocks, or insert custom promo/info banners on every Movie & Series details page.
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
            onClick={addCustomBlock}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300"
          >
            <Plus className="w-4 h-4" />
            Add Custom Block
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm transition-colors disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving...' : 'Save Layout Live'}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {blocks.map((block, index) => {
          const isCustom = Boolean(block.isCustom || block.type === 'custom');
          const isPlayer = block.type === 'hero_player';
          return (
            <div
              key={block.id}
              className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                block.visible
                  ? 'border-white/15 bg-[#12121a]'
                  : 'border-white/5 bg-[#0c0c12] opacity-65'
              }`}
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-white/10 text-xs font-bold text-amber-400 flex items-center justify-center flex-shrink-0">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-white">{block.label}</span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-white/10 text-white/60">
                        {block.type}
                      </span>
                      {isPlayer && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300">
                          Sticky Video Stage
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end md:self-center">
                  <button
                    type="button"
                    onClick={() => moveBlock(index, -1)}
                    disabled={index === 0}
                    className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/75 disabled:opacity-30"
                    title="Move Up"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveBlock(index, 1)}
                    disabled={index === blocks.length - 1}
                    className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/75 disabled:opacity-30"
                    title="Move Down"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={isPlayer}
                    onClick={() => updateBlock(block.id, { visible: !block.visible })}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      isPlayer
                        ? 'opacity-40 cursor-not-allowed bg-white/5 border-white/10 text-white/50'
                        : block.visible
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-white/55'
                    }`}
                  >
                    {block.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    {block.visible ? 'Visible' : 'Hidden'}
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => deleteCustomBlock(block.id)}
                      className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/15 transition-colors"
                      title="Delete custom block"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-3 border-t border-white/10">
                <div>
                  <label className="block text-[11px] font-semibold text-white/50 mb-1">
                    Admin Block Label
                  </label>
                  <input
                    type="text"
                    value={block.label}
                    onChange={(e) => updateBlock(block.id, { label: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-white/50 mb-1">
                    Section Heading Override (shown to users where applicable)
                  </label>
                  <input
                    type="text"
                    value={block.heading || ''}
                    placeholder="Default heading"
                    onChange={(e) => updateBlock(block.id, { heading: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white placeholder-white/30 focus:outline-none focus:border-amber-400"
                  />
                </div>

                {isCustom && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-white/50 mb-1">
                        Custom Banner Body Text
                      </label>
                      <textarea
                        rows={2}
                        value={block.bodyText || ''}
                        onChange={(e) => updateBlock(block.id, { bodyText: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-white/50 mb-1">
                        CTA Button Label (Optional)
                      </label>
                      <input
                        type="text"
                        value={block.buttonLabel || ''}
                        placeholder="e.g. Upgrade Now"
                        onChange={(e) => updateBlock(block.id, { buttonLabel: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-white/50 mb-1">
                        CTA Route / URL (e.g. /plans or /requests)
                      </label>
                      <input
                        type="text"
                        value={block.buttonUrl || ''}
                        placeholder="/plans"
                        onChange={(e) => updateBlock(block.id, { buttonUrl: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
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
