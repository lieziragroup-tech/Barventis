import { confirmAction } from '../../utils/confirmDialog';
import { useState, useMemo, useEffect } from 'react';
import { useLocation, useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { getRecipeDivision, getUserDivisionScope } from '../../services/locationService';
import { Search, Plus, Trash2, Save, X, UploadCloud, Coins, AlertTriangle, CheckCircle, ChefHat, RefreshCw, Download, Copy } from 'lucide-react';
import BulkImport from '../../components/BulkImport';
import Pagination from '../../components/shared/Pagination';
import { useData } from '../../contexts/DataContext';
import { api } from '../../services/api';
import {
  formatIDR, calculateIngredientCostResult, getRecipeCost, getPackUnitInfo, resolvePackInfo, formatCleanFullPackLabel
} from '../../services/costUtils';
import ErrorBoundary from '../../components/ErrorBoundary';


const rowUid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `r${Date.now()}${Math.random()}`);
const ensureUids = (arr = []) => arr.map(x => ({ ...x, _uid: x._uid ?? rowUid() }));

function RecipesInner({ categoryFilter } = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { profile } = useAuth();
  const userDivisionScope = getUserDivisionScope(profile?.role);
  const [divisionFilter, setDivisionFilter] = useState(() => (userDivisionScope === 'BAR' || userDivisionScope === 'KITCHEN') ? userDivisionScope : 'ALL');

  useEffect(() => {
    const qDiv = searchParams.get('division');
    if (qDiv && ['BAR', 'KITCHEN', 'ALL'].includes(qDiv.toUpperCase())) {
      setDivisionFilter(qDiv.toUpperCase());
    } else if (userDivisionScope === 'BAR' || userDivisionScope === 'KITCHEN') {
      setDivisionFilter(userDivisionScope);
    }
  }, [searchParams, userDivisionScope]);
  const {
    stock, recipes, handleSaveRecipe: onSaveRecipe, handleAddRecipe: onAddRecipe,
    handleDeleteRecipe: onDeleteRecipe, refreshData, showToast, unitConversionMap,
    branches, activeBranch, activeBranchId, canSwitchBranch
  } = useData();
  const [recalculating, setRecalculating] = useState(false);
  const [activeRecipe, setActiveRecipe] = useState(recipes[0] || null);
  const [search, setSearch] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('ALL');
  const [editedIngredients, setEditedIngredients] = useState(activeRecipe ? ensureUids(activeRecipe.ingredients) : []);
  const [editedSellingPrice, setEditedSellingPrice] = useState(activeRecipe ? Math.round(activeRecipe.selling_price) : 0);
  
  const [editedFixCostPct, setEditedFixCostPct] = useState(
    activeRecipe?.fix_cost_pct != null ? (parseFloat(activeRecipe.fix_cost_pct) * 100) : (api.getOverheadPct() * 100)
  );

  const [editedCategory, setEditedCategory] = useState(activeRecipe?.category || 'NON-KOPI');
  const [editedImageUrl, setEditedImageUrl] = useState(activeRecipe?.image_url || '');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [newMenuName, setNewMenuName] = useState('');
  const [newMenuCategory, setNewMenuCategory] = useState('KOPI');
  const [newMenuPrice, setNewMenuPrice] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [openDropdown, setOpenDropdown] = useState(null);
  const [selectedItems, setSelectedItems] = useState([]);
  const [showExportMenu, setShowExportMenu] = useState(false);

  // Pull recipes from another branch modal
  const [showPullBranchModal, setShowPullBranchModal] = useState(false);
  const [pullSourceBranchId, setPullSourceBranchId] = useState('');
  const [pullSourceRecipes, setPullSourceRecipes] = useState([]);
  const [pullSelectedIds, setPullSelectedIds] = useState([]);
  const [pullConflictMode, setPullConflictMode] = useState('SKIP');
  const [loadingPullRecipes, setLoadingPullRecipes] = useState(false);
  const [submittingPull, setSubmittingPull] = useState(false);

  const otherBranches = useMemo(
    () => (branches || []).filter(b => b.id !== activeBranchId && b.is_active !== false),
    [branches, activeBranchId]
  );

  const loadSourceBranchRecipes = async (branchId) => {
    if (!branchId) {
      setPullSourceRecipes([]);
      setPullSelectedIds([]);
      return;
    }
    setLoadingPullRecipes(true);
    try {
      const list = await api.getRecipesByBranch(branchId);
      setPullSourceRecipes(list || []);
      setPullSelectedIds((list || []).map(r => r.id));
    } catch (err) {
      if (showToast) showToast(err.message || 'Gagal memuat menu cabang sumber.', 'error');
      setPullSourceRecipes([]);
    } finally {
      setLoadingPullRecipes(false);
    }
  };

  const openPullBranchModal = () => {
    if (otherBranches.length === 0) {
      if (showToast) showToast('Belum ada cabang lain yang tersedia.', 'info');
      return;
    }
    const defaultSrc = otherBranches[0].id;
    setPullSourceBranchId(defaultSrc);
    setPullConflictMode('SKIP');
    setShowPullBranchModal(true);
    loadSourceBranchRecipes(defaultSrc);
  };

  const handleConfirmPullRecipes = async (e) => {
    e.preventDefault();
    if (!pullSourceBranchId || !activeBranchId || pullSelectedIds.length === 0) return;
    setSubmittingPull(true);
    try {
      const res = await api.cloneBranchData({
        sourceBranchId: pullSourceBranchId,
        targetBranchId: activeBranchId,
        copyMaterials: false,
        copySuppliers: false,
        copyRecipes: true,
        selectedRecipeIds: pullSelectedIds,
        conflictMode: pullConflictMode
      });
      if (refreshData) await refreshData();
      if (showToast) {
        showToast(
          `Selesai: ${res.recipes_copied || 0} menu ditambahkan, ${res.recipes_updated || 0} diperbarui.`,
          'success'
        );
      }
      setShowPullBranchModal(false);
    } catch (err) {
      if (showToast) showToast(err.message || 'Gagal menarik menu cabang.', 'error');
    } finally {
      setSubmittingPull(false);
    }
  };



  // resolvePackInfo diimport dari costUtils — tidak perlu definisi lokal lagi
  // ponytail: alias lokal untuk backward compat dengan code di bawah yang masih pakai parseFullPack
  const parseFullPack = resolvePackInfo;

  // Build a mapping of inventory items with their pack size info for smart unit selection
  const stockMap = useMemo(() => {
    const map = {};
    stock.forEach(item => {
      const packInfo = parseFullPack(item.full_pack, item.unit);
      const { packUnitLabel } = getPackUnitInfo(item.full_pack, item.unit);
      const usageUnits = [...new Set([packInfo.unit, packUnitLabel])];
      const effectivePrice = Number(item.new_price) > 0 ? Number(item.new_price) : Number(item.price || 0);

      const entry = {
        ...item,
        price: effectivePrice,
        packSize: packInfo.size,
        packContentUnit: packInfo.unit,
        packUnitLabel,
        packDataInconsistent: !packInfo.consistent,
        usageUnits,
        pricePerUnit: packInfo.size > 0 ? effectivePrice / packInfo.size : 0
      };

      if (item.id != null) map[`id_${item.id}`] = entry;
      if (item.name) {
        map[item.name] = entry;
        map[item.name.toLowerCase().trim()] = entry;
      }
    });
    return map;
  // parseFullPack = alias resolvePackInfo (pure fn dari costUtils, tidak perlu di deps)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stock]);

  // Select recipe
  const handleSelectRecipe = (r) => {
    setActiveRecipe(r);
    setEditedIngredients(ensureUids(r.ingredients || []));
    setEditedSellingPrice(Math.round(r.selling_price));
    setEditedFixCostPct(r.fix_cost_pct != null ? (parseFloat(r.fix_cost_pct) * 100) : (api.getOverheadPct() * 100));
    setEditedCategory(r.category || 'NON-KOPI');
    setEditedImageUrl(r.image_url || '');
    setOpenDropdown(null);
  };


  useEffect(() => {
    if (recipes.length === 0) return;
    
    // Check target recipe from searchParams (?targetRecipeId=... or ?targetRecipeName=...) or location.state
    const targetParamId = searchParams.get('targetRecipeId') || location.state?.targetRecipeId;
    const targetParamName = searchParams.get('targetRecipeName') || location.state?.targetRecipeName;
    if (targetParamId || targetParamName) {
      const target = recipes.find(r =>
        (targetParamId && String(r.id) === String(targetParamId)) ||
        (targetParamName && String(r.menu_name || '').toLowerCase().trim() === String(targetParamName).toLowerCase().trim())
      );
      if (target) {
        setTimeout(() => handleSelectRecipe(target), 0);
        if (location.state?.targetRecipeId || location.state?.targetRecipeName) {
          window.history.replaceState({}, document.title);
        }
        return;
      }
    }
    const stillExists = activeRecipe && recipes.some(r => r.menu_name === activeRecipe.menu_name);
    if (!stillExists) {
      setTimeout(() => handleSelectRecipe(recipes[0]), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipes]);

    // Ekstrak kategori unik dari data resep yang ada
  const availableCategories = useMemo(() => {
    const cats = new Set(recipes.map(r => r.category).filter(Boolean));
    return ['ALL', ...Array.from(cats).sort()];
  }, [recipes]);

  // Filter recipe list by Role Division (Bar vs Kitchen), Category, and Search
  const filteredRecipes = useMemo(() => {
    return recipes.filter(r => {
      const matchSearch = (r.menu_name || '').toLowerCase().includes(search.toLowerCase());
      const matchCategory = selectedCategoryFilter === 'ALL' || (r.category || '').toUpperCase() === selectedCategoryFilter.toUpperCase();
      const recDiv = getRecipeDivision(r);
      const matchDivision = divisionFilter === 'ALL' || recDiv === divisionFilter;

      if (categoryFilter) {
        const cat = (r.category || '').toUpperCase();
        const matchProp = categoryFilter === 'BEER' ? cat === 'BEER' : cat !== 'BEER';
        return matchSearch && matchCategory && matchDivision && matchProp;
      }
      return matchSearch && matchCategory && matchDivision;
    });
  }, [recipes, search, selectedCategoryFilter, divisionFilter, categoryFilter]);

  const RECIPES_PAGE_SIZE = 15;
  const [recipesPage, setRecipesPage] = useState(1);
  const paginatedRecipes = useMemo(() => {
    const start = (recipesPage - 1) * RECIPES_PAGE_SIZE;
    return filteredRecipes.slice(start, start + RECIPES_PAGE_SIZE);
  }, [filteredRecipes, recipesPage]);

  const toggleSelectAll = (e) => {
    if (e.target.checked) setSelectedItems(filteredRecipes.map(r => r.id));
    else setSelectedItems([]);
  };

  const handleExportData = async (type = 'ALL') => {
    const XLSX = await import('xlsx');

    // Determine which recipes to export
    let exportData = recipes;

    if (exportData.length === 0) {
      showToast?.('Tidak ada data resep untuk diekspor', 'warning');
      return;
    }

    const rows = exportData.map(r => {
      const { liveBasicCost, liveFoodCostPct } = computeLiveRecipeCost(r);
      const row = {
        'Kode Menu': r.recipe_code || r.pos_code || '',
        'Nama Menu': r.menu_name || '',
        'Kategori': r.category || '',
        'Harga Jual': r.selling_price || 0,
        'HPP (Basic Cost)': liveBasicCost || 0,
        'Food Cost %': ((liveFoodCostPct || 0) * 100).toFixed(2) + '%',
        'Fix Cost %': ((r.fix_cost_pct != null ? parseFloat(r.fix_cost_pct) : api.getOverheadPct()) * 100).toFixed(2) + '%',
      };

      // Add up to 10 ingredients
      const ings = r.ingredients || [];
      for (let i = 0; i < 10; i++) {
        const ing = ings[i];
        row[`Bahan ${i+1}`] = ing ? ing.item_name : '';
        row[`Qty ${i+1}`] = ing ? ing.qty_in_use : '';
        row[`Satuan ${i+1}`] = ing ? (ing.unit || 'gr') : '';
      }
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Recipes');

    const timestamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const filename = `Export_Recipes_${type}_${timestamp}.xlsx`;
    XLSX.writeFile(wb, filename);
    showToast?.(`Berhasil mengekspor data ${type}`, 'success');
  };

  const toggleSelectItem = (id) => {
    setSelectedItems(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const handleBulkDelete = async () => {
    if (!(await confirmAction(`Hapus ${selectedItems.length} resep terpilih secara permanen?`))) return;
    const failed = [];
    for (const id of selectedItems) {
      if (id) {
        try {
          await onDeleteRecipe(id);
        } catch {
          failed.push(id);
        }
      }
    }
    setSelectedItems([]);
    if (activeRecipe && selectedItems.includes(activeRecipe.id)) {
      setActiveRecipe(null);
    }
    if (failed.length > 0) {
      if (showToast) showToast(`${failed.length} resep gagal dihapus.`, 'error');
      else window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: `${failed.length} resep gagal dihapus.`, type: 'warning' } }));
    }
  };


  const resolveIngredient = ing => ing.material_id
    ? stockMap[`id_${ing.material_id}`]
    : stockMap[String(ing.item_name || '').trim().toLowerCase()];
  const getRowCost = ing => {
    const material = resolveIngredient(ing);
    return material
      ? calculateIngredientCostResult(material, ing.qty_in_use, ing.unit, unitConversionMap)
      : { resolved: false, amount: 0, reason: `Bahan "${ing.item_name}" tidak ditemukan di stok.` };
  };
  const calcRowAmount = ing => getRowCost(ing).amount;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const subtotal = useMemo(() => editedIngredients.reduce((acc, ing) => acc + calcRowAmount(ing), 0), [editedIngredients, stockMap, unitConversionMap]);

  const fixCostPctFraction = (parseFloat(editedFixCostPct) || 0) / 100;
  const fixCost = useMemo(() => Math.round(subtotal * fixCostPctFraction), [subtotal, fixCostPctFraction]);
  const basicCost = useMemo(() => Math.round(subtotal + fixCost), [subtotal, fixCost]);
  const hasCostError = editedIngredients.some(ingredient => ingredient.item_name && !getRowCost(ingredient).resolved);
  const foodCostPct = useMemo(() => editedSellingPrice > 0 ? (basicCost / editedSellingPrice) : 0, [basicCost, editedSellingPrice]);

  // Precompute live cost for all recipes once — tidak per-render per-card
  const liveCostMap = useMemo(() => {
    const map = {};
    recipes.forEach(recipe => {
      const fixCostPct = recipe.fix_cost_pct != null ? parseFloat(recipe.fix_cost_pct) : api.getOverheadPct();
      const cost = getRecipeCost(recipe.ingredients || [], resolveIngredient, unitConversionMap, fixCostPct);
      const sellingPrice = Number(recipe.selling_price) || 0;
      map[recipe.id] = {
        liveBasicCost: cost.resolved ? cost.basicCost : null,
        liveFoodCostPct: cost.resolved && sellingPrice > 0 ? cost.basicCost / sellingPrice : 0,
      };
    });
    return map;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipes, stockMap, unitConversionMap]);

  const computeLiveRecipeCost = (recipe) => liveCostMap[recipe.id] ?? { liveBasicCost: 0, liveFoodCostPct: 0 };

  // Ingredient actions
  const handleQtyChange = (idx, val) => {
    const updated = [...editedIngredients];
    updated[idx] = { ...updated[idx], qty_in_use: parseFloat(val) || 0 };
    setEditedIngredients(updated);
  };

  const handleUnitChange = (idx, newUnit) => {
    const updated = [...editedIngredients];
    const info = stockMap[updated[idx].item_name];
    updated[idx] = {
      ...updated[idx],
      unit: newUnit,
      // Update unit_price reference based on unit choice
      unit_price: info ? (info.new_price || info.price) : updated[idx].unit_price
    };
    setEditedIngredients(updated);
  };

  const handleAddIngredient = () => {
    setEditedIngredients([...editedIngredients, { item_name: '', qty_in_use: 0, unit: 'gr', unit_price: 0, amount: 0, _uid: rowUid() }]);
  };

  const handleRemoveIngredient = (idx) => {
    setEditedIngredients(editedIngredients.filter((_, i) => i !== idx));
  };

  const handleSelectItem = (idx, item) => {
    const info = stockMap[item.name];
    const defaultUnit = info ? info.packContentUnit : 'gr';
    const updated = [...editedIngredients];
    updated[idx] = {
      ...updated[idx],
      item_name: item.name,
      material_id: item.id,
      unit: defaultUnit,
      unit_price: Number(item.new_price) > 0 ? Number(item.new_price) : Number(item.price || 0)
    };
    setEditedIngredients(updated);
    setOpenDropdown(null);
  };


  const handleSaveRecipe = async () => {
    if (!activeRecipe) return;
    if (hasCostError) {
      showToast?.('Periksa bahan dan satuan yang ditandai sebelum menyimpan resep.', 'error');
      return;
    }
    if (!(await confirmAction(`Simpan perubahan resep "${activeRecipe.menu_name}"?`))) return;
    const savedIngredients = editedIngredients
      .filter(ing => ing.item_name !== '')
      .map(ing => {
        // Prefer already-known material_id; fall back to lookup by name for new rows
        const mat = ing.material_id ? null : stock.find(s => s.name === ing.item_name);
        return {
          ...ing,
          material_id: ing.material_id ?? mat?.id ?? null,
          amount: calcRowAmount(ing)
        };
      })
      .filter(ing => ing.material_id !== null);

    const updatedRecipe = {
      ...activeRecipe,
      category: editedCategory,
      selling_price: editedSellingPrice,
      image_url: editedImageUrl,
      subtotal, fix_cost: fixCost, basic_cost: basicCost,

      fix_cost_pct: fixCostPctFraction,
      food_cost_pct: foodCostPct,
      total_cost: basicCost,
      ingredients: savedIngredients
    };
    try {
      await onSaveRecipe(updatedRecipe);
      if (showToast) showToast('Resep disimpan.', 'success');
    } catch (err) {
      if (showToast) showToast(err.message || 'Gagal menyimpan resep', 'error');
      else window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: 'Gagal menyimpan resep: ' + err.message, type: 'warning' } }));
    }
  };


  const handleRecalculateAll = async () => {
    if (!(await confirmAction('Hitung ulang HPP semua resep sesuai harga bahan terbaru?'))) return;
    setRecalculating(true);
    try {
      const result = await api.recalculateAllRecipes();
      showToast?.(`${result.updated} dari ${result.total} resep diperbarui.`, 'success');
      if (refreshData) await refreshData();
    } catch (err) {
      showToast?.(err.message || 'Gagal menghitung ulang resep', 'error');
    } finally {
      setRecalculating(false);
    }
  };

  // Add new recipe
  const handleAddNewRecipe = async (e) => {
    e.preventDefault();
    if (!newMenuName.trim()) return;
    const newRecipe = {
      menu_name: newMenuName.trim(),
      category: newMenuCategory,
      image_url: newImageUrl,
      total_cost: 0, yield: '1',
      ingredients: [],
      subtotal: 0, fix_cost: 0, basic_cost: 0,
      food_cost_pct: 0,
      selling_price: Math.round(Number(newMenuPrice) || 0)
    };
    try {
      if (onAddRecipe) await onAddRecipe(newRecipe);
      setShowAddModal(false);
      setNewMenuName('');
      setNewMenuPrice('');
      setNewImageUrl('');
      setActiveRecipe(newRecipe);
      setEditedIngredients([]);
      setEditedSellingPrice(parseInt(newMenuPrice) || 0);
      setEditedFixCostPct(api.getOverheadPct() * 100);
      setEditedCategory(newMenuCategory);
      setEditedImageUrl(newImageUrl);
    } catch (err) {
      if (showToast) showToast(err.message || 'Gagal menambahkan resep', 'error');
      else window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: 'Gagal menambahkan resep: ' + err.message, type: 'warning' } }));
    }
  };


  const getCostBadge = (pct) => {
    const p = (Number(pct) || 0) * 100;
    if (p < 27) return 'badge-success';
    if (p <= 30) return 'badge-warning';
    return 'badge-danger';
  };

  // Get available units for a given ingredient
  const getUnitsForItem = (itemName) => {
    const info = stockMap[itemName];
    if (!info) return ['gr', 'ml', 'pcs', 'pck'];
    return info.usageUnits;
  };

  // Get pack info label for display
  const getPackLabel = (itemName) => {
    const info = stockMap[itemName];
    if (!info) return '';
    return formatCleanFullPackLabel(info.full_pack, info.unit);
  };

  return (
    <div className="recipes-layout" style={{ display: 'flex', gap: '24px', height: 'calc(100vh - 180px)', fontFamily: 'var(--font-sans)', animation: 'fadeIn 0.3s ease' }}>
      {/* Left: Recipe List */}
      <div className="glass-card recipes-list-panel" style={{ width: '310px', display: 'flex', flexDirection: 'column', padding: '20px', flexShrink: 0, border: '1px solid var(--border)' }}>
          {/* Division Scope & Search & Category Filter */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
            {userDivisionScope === 'ALL' ? (
              <div style={{ display: 'flex', gap: '4px', padding: '3px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                {[
                  { id: 'ALL', label: 'Semua Divisi' },
                  { id: 'BAR', label: 'Resep Bar' },
                  { id: 'KITCHEN', label: 'Resep Kitchen' }
                ].map(d => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => { setDivisionFilter(d.id); setSelectedCategoryFilter('ALL'); setRecipesPage(1); }}
                    style={{
                      flex: 1,
                      padding: '5px 6px',
                      fontSize: '0.72rem',
                      fontWeight: divisionFilter === d.id ? 700 : 600,
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      background: divisionFilter === d.id ? 'var(--accent)' : 'transparent',
                      color: divisionFilter === d.id ? '#fff' : 'var(--text-secondary)'
                    }}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            ) : (
              <div style={{ padding: '6px 10px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent)' }}>
                Divisi Aktif: {divisionFilter === 'KITCHEN' ? 'Kitchen (Resep & Masakan)' : 'Bar (Minuman & Kopi)'}
              </div>
            )}
            <div style={{ position: 'relative' }}>
              <Search size={16} style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input 
                type="text" 
                placeholder="Cari resep menu..." 
                className="form-control premium-input" 
                style={{ paddingLeft: '38px', height: '38px' }} 
                value={search} 
                onChange={e => { setSearch(e.target.value); setRecipesPage(1); }} 
              />
            </div>
            <select
              className="form-control premium-input"
              style={{ height: '36px', fontSize: '0.8rem', padding: '4px 10px', background: 'var(--bg-secondary)', fontWeight: 600, color: 'var(--text-primary)' }}
              value={selectedCategoryFilter}
              onChange={e => { setSelectedCategoryFilter(e.target.value); setRecipesPage(1); }}
            >
              <option value="ALL">Semua Kategori ({filteredRecipes.length})</option>
              {availableCategories.filter(c => c !== 'ALL').map(c => (
                <option key={c} value={c}>
                  {c} ({recipes.filter(r => r.category === c && (divisionFilter === 'ALL' || getRecipeDivision(r) === divisionFilter)).length})
                </option>
              ))}
            </select>
          </div>

        {selectedItems.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', padding: '10px', borderRadius: 'var(--radius-md)' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', textAlign: 'center' }}>{selectedItems.length} Resep Terpilih</span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button className="btn premium-btn premium-btn-danger" style={{ flex: 1, padding: '6px 0', fontSize: '0.8rem', background: 'var(--danger-glow)', color: 'var(--danger-text)' }} onClick={handleBulkDelete}>
                <Trash2 size={14} style={{ marginRight: '4px' }}/> Hapus
              </button>
              <button className="btn premium-btn premium-btn-secondary" style={{ flex: 1, padding: '6px 0', fontSize: '0.8rem' }} onClick={() => setSelectedItems([])}>Batal</button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
            <button 
              className="btn premium-btn premium-btn-primary" 
              style={{ flex: 1, fontSize: '0.825rem', height: '38px', borderRadius: 'var(--radius-md)' }} 
              onClick={() => setShowAddModal(true)}
            >
              <Plus size={15} /> Tambah Menu
            </button>
            {canSwitchBranch && otherBranches.length > 0 && (
              <button
                className="btn premium-btn premium-btn-secondary"
                style={{ width: '38px', height: '38px', padding: 0, borderRadius: 'var(--radius-md)' }}
                onClick={openPullBranchModal}
                title="Tarik Menu & Harga dari Cabang Lain"
              >
                <Copy size={15} />
              </button>
            )}
            <button 
              className="btn premium-btn premium-btn-secondary" 
              style={{ width: '38px', height: '38px', padding: 0, borderRadius: 'var(--radius-md)' }} 
              onClick={() => setShowBulkImport(true)} 
              title="Bulk Import Resep"
            >
              <UploadCloud size={15} />
            </button>
            <button
              className="btn premium-btn premium-btn-secondary"
              style={{ width: '38px', height: '38px', padding: 0, borderRadius: 'var(--radius-md)' }}
              onClick={handleRecalculateAll}
              disabled={recalculating}
              title="Hitung ulang HPP semua resep"
            >
              <RefreshCw size={15} className={recalculating ? 'spin' : ''} />
            </button>

            {/* Export Menu Dropdown */}
            <div style={{ position: 'relative' }}>
              <button
                className="btn premium-btn premium-btn-secondary"
                style={{ width: '38px', height: '38px', padding: 0, borderRadius: 'var(--radius-md)' }}
                onClick={() => setShowExportMenu(!showExportMenu)}
                title="Export Data"
              >
                <Download size={15} />
              </button>

              {showExportMenu && (
                <>
                  <div
                    style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 99 }}
                    onClick={() => setShowExportMenu(false)}
                  />
                  <div style={{
                    position: 'absolute', top: 'calc(100% + 4px)', right: 0,
                    background: 'var(--bg-primary)', border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)', padding: '4px', zIndex: 100,
                    minWidth: '160px', boxShadow: 'var(--shadow-lg)'
                  }}>
                    <button
                      style={{ width: '100%', textAlign: 'left', padding: '8px 12px', fontSize: '0.8rem', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
                      onMouseEnter={e => e.target.style.background = 'var(--bg-secondary)'}
                      onMouseLeave={e => e.target.style.background = 'transparent'}
                      onClick={() => { handleExportData('ALL'); setShowExportMenu(false); }}
                    >
                      Export Semua Resep
                    </button>
                      <button
                        style={{ width: '100%', textAlign: 'left', padding: '8px 12px', fontSize: '0.8rem', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-primary)', borderRadius: 'var(--radius-sm)' }}
                        onMouseEnter={e => e.target.style.background = 'var(--bg-secondary)'}
                        onMouseLeave={e => e.target.style.background = 'transparent'}
                        onClick={() => { handleExportData(); setShowExportMenu(false); }}
                      >
                        Export Data
                      </button>
                    </div>
                  </>
              )}
            </div>
          </div>
        )}

        {/* Recipe List */}
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: '8px', paddingLeft: '8px' }}>
          <input type="checkbox" checked={filteredRecipes.length > 0 && selectedItems.length === filteredRecipes.length} onChange={toggleSelectAll} style={{ cursor: 'pointer', marginRight: '8px' }} />
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Pilih Semua</span>
        </div>
        <div className="glass-scrollbar" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', paddingRight: '4px' }}>
          {paginatedRecipes.map(r => {
            const isActive = activeRecipe && activeRecipe.menu_name === r.menu_name;
            const { liveBasicCost, liveFoodCostPct } = computeLiveRecipeCost(r);
            const pct = liveFoodCostPct;
            const pctDisplay = ((Number(pct) || 0) * 100).toFixed(0); // M-5: pct is always a fraction
            return (
              <div
                key={r.id ?? r.menu_name}
                className={`recipe-nav-item ${isActive ? 'active' : ''}`}
                style={{ justifyContent: 'space-between', display: 'flex', alignItems: 'center', background: selectedItems.includes(r.id) ? 'rgba(59,130,246,0.05)' : '' }}
                onClick={() => handleSelectRecipe(r)}
              >
                <div style={{ display: 'flex', alignItems: 'center', minWidth: 0, flex: 1 }}>
                  <input type="checkbox" checked={selectedItems.includes(r.id)} onChange={(e) => { e.stopPropagation(); toggleSelectItem(r.id); }} style={{ cursor: 'pointer', marginRight: '8px' }} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {r.menu_name}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      HPP: {liveBasicCost == null ? 'Perlu cek bahan' : formatIDR(liveBasicCost)}
                    </div>
                  </div>
                </div>
                <span 
                  className={`badge ${getCostBadge(pct)}`} 
                  style={{ 
                    fontSize: '0.65rem', 
                    padding: '3px 8px', 
                    flexShrink: 0,
                    background: pct < 0.27 ? 'rgba(81,207,102,0.08)' : pct <= 0.3 ? 'rgba(252,196,25,0.08)' : 'rgba(255,107,107,0.08)',
                    border: pct < 0.27 ? '1px solid rgba(81,207,102,0.2)' : pct <= 0.3 ? '1px solid rgba(252,196,25,0.2)' : '1px solid rgba(255,107,107,0.2)',
                    color: pct < 0.27 ? 'var(--success)' : pct <= 0.3 ? 'var(--warning)' : 'var(--danger)'
                  }}
                >
                  {pctDisplay}%
                </span>
              </div>
            );
          })}
          {filteredRecipes.length === 0 && (
            <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--text-muted)', fontSize: '0.825rem', fontStyle: 'italic' }}>
              Tidak ada resep ditemukan
            </div>
          )}
        </div>
        <Pagination
          page={recipesPage}
          pageSize={RECIPES_PAGE_SIZE}
          totalCount={filteredRecipes.length}
          onPageChange={setRecipesPage}
          itemLabel="resep"
        />
      </div>

      {/* Right: Recipe Editor */}
      {activeRecipe ? (
        <div className="glass-card animate-fade-in" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '20px 24px', overflowY: 'auto', overflowX: 'hidden', border: '1px solid var(--border)' }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '18px', marginBottom: '18px', borderBottom: '1px solid var(--border)', flexWrap: 'wrap', gap: '16px' }}>
            <div>
              <span className="badge" style={{ marginBottom: '6px', background: 'var(--accent-glow)', color: 'var(--accent)', border: '1px solid rgba(79,110,247,0.15)', fontSize: '0.65rem', padding: '3px 8px' }}>
                Resep & HPP
              </span>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>{activeRecipe.menu_name}</h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '2px' }}>Atur takaran bahan per porsi.</p>
            </div>
            
            <div style={{ display: 'flex', gap: '12px', flexShrink: 0 }}>
              {/* Cost Card 1 */}
              <div style={{ 
                background: 'linear-gradient(135deg, rgba(76, 110, 245, 0.06) 0%, rgba(76, 110, 245, 0.01) 100%)', 
                border: '1px solid rgba(76, 110, 245, 0.2)', 
                padding: '10px 16px', 
                borderRadius: 'var(--radius-lg)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                minWidth: '150px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
              }}>

                <div>
                  <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 700 }}>HPP (Basic Cost)</div>
                  <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-primary)', marginTop: '1px' }}>{hasCostError ? 'Perlu cek bahan' : formatIDR(basicCost)}</div>
                </div>
              </div>

              {/* Cost Card 2 */}
              <div style={{ 
                background: foodCostPct < 0.27 
                  ? 'linear-gradient(135deg, rgba(81, 207, 102, 0.06) 0%, rgba(81, 207, 102, 0.01) 100%)' 
                  : foodCostPct <= 0.3 
                    ? 'linear-gradient(135deg, rgba(252, 196, 25, 0.06) 0%, rgba(252, 196, 25, 0.01) 100%)' 
                    : 'linear-gradient(135deg, rgba(255, 107, 107, 0.06) 0%, rgba(255, 107, 107, 0.01) 100%)', 
                border: foodCostPct < 0.27 
                  ? '1px solid rgba(81, 207, 102, 0.2)' 
                  : foodCostPct <= 0.3 
                    ? '1px solid rgba(252, 196, 25, 0.2)' 
                    : '1px solid rgba(255, 107, 107, 0.2)', 
                padding: '10px 16px', 
                borderRadius: 'var(--radius-lg)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                minWidth: '150px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
              }}>

                <div>
                  <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 700 }}>Food Cost %</div>
                  <div style={{ 
                    fontWeight: 800, fontSize: '1.05rem', 
                    color: foodCostPct < 0.27 
                      ? 'var(--success)' 
                      : foodCostPct <= 0.3 
                        ? 'var(--warning)' 
                        : 'var(--danger)',
                    marginTop: '1px' 
                  }}>
                    {(foodCostPct * 100).toFixed(1)}%
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Selling Price + Category */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '20px', marginBottom: '20px' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Kategori Menu</label>
              <select
                className="form-control premium-input"
                value={editedCategory}
                onChange={e => setEditedCategory(e.target.value)}
                style={{ height: '40px' }}
              >
                <optgroup label="Menu Bar & Minuman">
                  <option value="KOPI">Kopi</option>
                  <option value="NON-KOPI">Non-Kopi</option>
                  <option value="MOCKTAIL">Mocktail</option>
                  <option value="JUICE">Juice</option>
                  <option value="TEA">Tea</option>
                  <option value="BEER">Beer &amp; Alcohol</option>
                </optgroup>
                <optgroup label="Menu Kitchen & Masakan">
                  <option value="MAIN COURSE">Main Course / Hidangan Utama</option>
                  <option value="APPETIZER">Appetizer &amp; Snack</option>
                  <option value="PASTA & NOODLE">Pasta &amp; Noodle</option>
                  <option value="SOUP & SALAD">Soup &amp; Salad</option>
                  <option value="DESSERT">Dessert &amp; Pastry</option>
                  <option value="SAUCE & PREP">Sauce &amp; Bumbu Prep Dapur</option>
                </optgroup>
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Harga Jual (IDR)</label>
              <input 
                type="number" 
                className="form-control premium-input" 
                style={{ height: '40px', fontWeight: 700 }}
                value={editedSellingPrice} 
                onChange={e => setEditedSellingPrice(parseInt(e.target.value) || 0)} 
              />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Fix Cost (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                className="form-control premium-input"
                style={{ height: '40px' }}
                value={editedFixCostPct}
                onChange={e => setEditedFixCostPct(e.target.value)}
              />
            </div>
            <div className="form-group" style={{ marginBottom: 0, gridColumn: '1 / -1' }}>
              <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>URL Gambar Menu</label>
              <input 
                type="text" 
                className="form-control premium-input" 
                style={{ height: '40px' }}
                placeholder="https://example.com/image.jpg" 
                value={editedImageUrl} 
                onChange={e => setEditedImageUrl(e.target.value)} 
              />
            </div>
          </div>

          {/* Ingredients Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '1px' }}>
              Komposisi Bahan Baku
            </h3>
            <button 
              className="btn premium-btn premium-btn-secondary" 
              style={{ padding: '6px 14px', fontSize: '0.8rem', borderRadius: 'var(--radius-md)', display: 'flex', gap: '6px' }} 
              onClick={handleAddIngredient}
            >
              <Plus size={14} /> Tambah Bahan
            </button>
          </div>

          {/* Ingredients Table */}
          <div className="table-container glass-scrollbar" style={{ flex: 1, overflowY: 'auto', overflowX: 'auto', minHeight: '140px', marginBottom: '16px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)' }}>
            <table className="custom-table premium-table" style={{ width: '100%', minWidth: '750px', marginBottom: '120px' }}>
              <thead>
                <tr>
                  <th style={{ width: '28%' }}>Bahan Baku</th>
                  <th style={{ width: '12%', textAlign: 'right' }}>Jumlah</th>
                  <th style={{ width: '12%' }}>Satuan</th>
                  <th style={{ width: '18%' }}>Kemasan</th>
                  <th style={{ width: '15%', textAlign: 'right' }}>Harga/Pack</th>
                  <th style={{ width: '12%', textAlign: 'right' }}>Subtotal</th>
                  <th style={{ width: '3%', textAlign: 'center' }}></th>
                </tr>
              </thead>
              <tbody>
                {editedIngredients.map((ing, idx) => {
                  const rowCost = getRowCost(ing);
                  const rowAmount = rowCost.amount;
                  const availableUnits = getUnitsForItem(ing.item_name);
                  const packLabel = getPackLabel(ing.item_name);
                  const info = stockMap[ing.item_name];
                  const unresolved = ing.item_name && !rowCost.resolved;

                  return (
                    <tr key={ing._uid ?? idx} style={unresolved ? { background: 'rgba(224,82,82,0.07)' } : undefined}
                        title={unresolved ? rowCost.reason : undefined}>
                      {/* Item Name with Autocomplete + Direct Shortcut to Stock Ledger Debounced Search */}
                      <td style={{ position: 'relative' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <input
                            type="text"
                            className="form-control premium-input table-input"
                            style={{ flex: 1 }}
                            placeholder="Ketik nama bahan..."
                            value={ing.item_name}
                            onFocus={() => setOpenDropdown(idx)}
                            onChange={(e) => {
                              const updated = [...editedIngredients];
                              updated[idx] = { ...updated[idx], item_name: e.target.value, material_id: null };
                              setEditedIngredients(updated);
                              setOpenDropdown(idx);
                            }}
                            onBlur={() => setTimeout(() => setOpenDropdown(null), 250)}
                          />
                          {ing.item_name && ing.item_name.trim() !== '' && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{
                                padding: '5px 8px',
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                                borderRadius: '6px',
                                color: 'var(--accent)',
                                borderColor: 'rgba(16, 185, 129, 0.35)',
                                background: 'rgba(16, 185, 129, 0.08)',
                                flexShrink: 0
                              }}
                              title={`Lihat detail "${ing.item_name}" di Buku Stok (Stock Ledger)`}
                              onClick={() => navigate(`/dashboard/sistem?tab=stock-ledger&search=${encodeURIComponent(ing.item_name.trim())}`)}
                            >
                              Cek Stok ↗
                            </button>
                          )}
                        </div>
                        {openDropdown === idx && (
                          <ul className="search-results-list glass-scrollbar" style={{ 
                            background: 'var(--bg-secondary)', 
                            border: '1px solid var(--border)', 
                            borderRadius: 'var(--radius-lg)',
                            boxShadow: 'var(--shadow-lg)',
                            zIndex: 1000,
                            padding: '4px',
                            marginTop: '2px'
                          }}>
                            {stock
                              .filter(item => item.name.toLowerCase().includes((ing.item_name || '').toLowerCase()))
                              .slice(0, 8)
                              .map(item => (
                                <li
                                  key={item.id ?? item.name}
                                  className="search-results-item"
                                  style={{ borderRadius: 'var(--radius-sm)', padding: '8px 12px' }}
                                  onMouseDown={() => handleSelectItem(idx, item)}
                                >
                                  <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.825rem' }}>{item.name}</div>
                                  <div style={{ fontSize: '0.675rem', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', gap: '8px' }}>
                                    <span>{item.category}</span>
                                    <span>•</span>
                                    <span>{item.full_pack}</span>
                                    <span>•</span>
                                    <span style={{ color: 'var(--accent)' }}>{formatIDR(Number(item.new_price) > 0 ? item.new_price : item.price)}</span>
                                  </div>
                                </li>
                              ))}
                            {stock.filter(item => item.name.toLowerCase().includes((ing.item_name || '').toLowerCase())).length === 0 && (
                              <li className="search-results-item" style={{ color: 'var(--text-muted)', fontStyle: 'italic', fontSize: '0.75rem', padding: '8px 12px' }}>
                                Tidak ditemukan di inventory
                              </li>
                            )}
                          </ul>
                        )}
                      </td>

                      {/* Qty */}
                      <td>
                        <input
                          type="number"
                          step="any"
                          className="form-control premium-input table-input"
                          style={{ textAlign: 'right', fontWeight: 600 }}
                          value={ing.qty_in_use}
                          onChange={e => handleQtyChange(idx, e.target.value)}
                        />
                      </td>

                      {/* Unit Selector */}
                      <td>
                        <select
                          className="form-control premium-input table-input table-select"
                          value={ing.unit || 'gr'}
                          onChange={e => handleUnitChange(idx, e.target.value)}
                        >
                          {availableUnits.map(u => (
                            <option key={u} value={u}>{u.toUpperCase()}</option>
                          ))}
                        </select>
                      </td>

                      {/* Pack Info */}
                      <td style={{ fontSize: '0.7rem', color: info?.packDataInconsistent ? 'var(--danger, #e05252)' : 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={info?.packDataInconsistent ? `Full Pack "${info?.full_pack}" tidak cocok dengan Satuan "${info?.unit}" — cek data master bahan ini.` : packLabel}>
                        {info?.packDataInconsistent && <AlertTriangle size={11} style={{ verticalAlign: '-2px', marginRight: '3px' }} />}
                        {packLabel || '-'}
                      </td>

                      {/* Price per pack */}
                       <td style={{ textAlign: 'right', fontSize: '0.75rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={info ? formatIDR(Number(info.new_price) > 0 ? info.new_price : info.price) : formatIDR(ing.unit_price)}>
                        {info ? formatIDR(Number(info.new_price) > 0 ? info.new_price : info.price) : formatIDR(ing.unit_price)}
                      </td>

                      {/* Amount */}
                      <td style={{ textAlign: 'right', fontWeight: 700, fontSize: '0.75rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={unresolved ? rowCost.reason : formatIDR(rowAmount)}>
                        {unresolved ? 'Periksa satuan' : formatIDR(rowAmount)}
                      </td>

                      {/* Remove */}
                      <td style={{ textAlign: 'center' }}>
                        <button 
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: '6px', borderRadius: 'var(--radius-sm)', transition: 'all 0.2s' }} 
                          className="premium-btn-danger"
                          onClick={() => handleRemoveIngredient(idx)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {editedIngredients.length === 0 && (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--text-muted)', fontStyle: 'italic', fontSize: '0.825rem' }}>
                      Belum ada bahan. Klik Tambah Bahan.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Bottom Calculation Bar - sticky */}
          <div className="recipe-summary-bar" style={{ 
            display: 'flex', 
            justifyContent: 'space-between', 
            alignItems: 'center', 
            background: '#ffffff', 
            border: '1px solid var(--border)', 
            padding: '12px 20px', 
            borderRadius: 'var(--radius-lg)', 
            flexShrink: 0,
            marginTop: 'auto',
            position: 'sticky',
            bottom: 0,
            zIndex: 10,
            boxShadow: '0 -4px 16px rgba(0,0,0,0.08)',
            backdropFilter: 'blur(10px)'
          }}>
            <div className="recipe-summary-info" style={{ display: 'flex', gap: '24px', fontSize: '0.825rem', color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
              <span>Subtotal: <strong style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{formatIDR(subtotal)}</strong></span>
              <span className="recipe-summary-divider" style={{ width: 1, background: 'var(--border)', height: '14px', alignSelf: 'center' }} />
              <span>Fix Cost ({parseFloat(editedFixCostPct) || 0}%): <strong style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{formatIDR(fixCost)}</strong></span>
              <span className="recipe-summary-divider" style={{ width: 1, background: 'var(--border)', height: '14px', alignSelf: 'center' }} />
              <span>HPP Gabungan: <strong style={{ color: 'var(--accent)', fontWeight: 800 }}>{hasCostError ? 'Perlu cek bahan' : formatIDR(basicCost)}</strong></span>
            </div>
            <div className="recipe-summary-actions" style={{ display: 'flex', gap: '12px' }}>
              {activeRecipe && activeRecipe.id && (
                <button 
                  className="btn premium-btn premium-btn-danger" 
                  style={{ padding: '10px 20px', fontSize: '0.85rem', borderRadius: 'var(--radius-md)', display: 'flex', gap: '8px', background: 'var(--danger-glow)', color: 'var(--danger-text)', border: '1px solid rgba(220, 38, 38, 0.2)' }} 
                  onClick={async () => {
                    if ((await confirmAction(`Hapus resep "${activeRecipe.menu_name}"?`))) {
                      try {
                        await onDeleteRecipe(activeRecipe.id);
                        setActiveRecipe(null);
                        if (showToast) showToast('Resep dihapus.', 'success');
                      } catch (err) {
                        if (showToast) showToast(err.message || 'Gagal menghapus resep', 'error');
                        else window.dispatchEvent(new CustomEvent('barventis:toast', { detail: { message: 'Gagal menghapus resep: ' + err.message, type: 'warning' } }));
                      }
                    }
                  }}
                >
                  <Trash2 size={15} /> Hapus
                </button>
              )}
              <button 
                className="btn premium-btn premium-btn-primary" 
                style={{ padding: '10px 20px', fontSize: '0.85rem', borderRadius: 'var(--radius-md)', display: 'flex', gap: '8px' }} 
                onClick={handleSaveRecipe}
              >
                <Save size={15} /> Simpan
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-card" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', minHeight: '60vh', border: '1px solid var(--border)' }}>
          <ChefHat size={48} style={{ opacity: 0.2, marginBottom: '16px' }} />
          <h4 style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.95rem', marginBottom: '4px' }}>Pilih Resep Menu</h4>
          <p style={{ fontSize: '0.85rem', maxWidth: '240px', textAlign: 'center' }}>Pilih menu di kiri atau tambah baru.</p>
        </div>
      )}

      {/* Add New Recipe Slide-over Modal */}
      {showAddModal && (
        <div style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)', zIndex: 3000, display: 'flex', justifyContent: 'flex-end', animation: 'fadeIn 0.2s ease' }} onClick={() => setShowAddModal(false)}>
          <div style={{ width: '100%', maxWidth: '400px', background: 'var(--bg-primary)', height: '100vh', padding: '32px 24px', overflowY: 'auto', borderLeft: '1px solid var(--border)', boxShadow: '-10px 0 30px rgba(0,0,0,0.1)', animation: 'slideInRight 0.3s ease' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Tambah Resep</h3>
              <button style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-muted)' }} onClick={() => setShowAddModal(false)}>
                <X size={16} />
              </button>
            </div>
            
            <form onSubmit={handleAddNewRecipe} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Nama Menu</label>
                <input 
                  type="text" 
                  className="form-control" 
                  style={{ height: '40px' }}
                  placeholder="contoh: Iced Matcha Latte" 
                  required 
                  value={newMenuName} 
                  onChange={e => setNewMenuName(e.target.value)} 
                />
              </div>
              
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Kategori</label>
                <select 
                  className="form-control" 
                  style={{ height: '40px' }}
                  value={newMenuCategory} 
                  onChange={e => setNewMenuCategory(e.target.value)}
                >
                  <option value="KOPI">Kopi</option>
                  <option value="NON-KOPI">Non-Kopi</option>
                  <option value="MOCKTAIL">Mocktail</option>
                  <option value="JUICE">Juice</option>
                  <option value="TEA">Tea</option>
                  <option value="BEER">Beer & Alcohol</option>
                </select>
              </div>
              
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Harga Jual (IDR)</label>
                <input 
                  type="number" 
                  className="form-control" 
                  style={{ height: '40px' }}
                  placeholder="contoh: 35000" 
                  value={newMenuPrice} 
                  onChange={e => setNewMenuPrice(e.target.value)} 
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0, marginTop: '16px' }}>
                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>URL Gambar Menu</label>
                <input 
                  type="text" 
                  className="form-control" 
                  style={{ height: '40px' }}
                  placeholder="https://example.com/image.jpg" 
                  value={newImageUrl} 
                  onChange={e => setNewImageUrl(e.target.value)} 
                />
              </div>
              
              <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
                <button type="button" className="btn btn-secondary" style={{ flex: 1, height: '44px', borderRadius: 'var(--radius-md)' }} onClick={() => setShowAddModal(false)}>Batal</button>
                <button type="submit" className="btn btn-primary" style={{ flex: 2, height: '44px', borderRadius: 'var(--radius-md)', fontWeight: 700 }}>Buat Resep</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      <BulkImport
        isOpen={showBulkImport}
        onClose={() => setShowBulkImport(false)}
        type="recipes"
        title="Import Resep & Harga"
        description="Unggah data menu dari Excel."
        onCommit={async (rows) => {

          const normalizedRows = rows.map(row => {
            const out = { ...row };
            if (row.fix_cost_pct_input !== undefined && row.fix_cost_pct_input !== '') {
              const n = parseFloat(row.fix_cost_pct_input);
              if (!isNaN(n)) out.fix_cost_pct = n / 100;
            }
            if (row.food_cost_pct_input !== undefined && row.food_cost_pct_input !== '') {
              const n = parseFloat(row.food_cost_pct_input);
              if (!isNaN(n)) out.food_cost_pct = n / 100;
            }
            if (row.price_adjustment_input !== undefined && row.price_adjustment_input !== '') {
              const n = Math.round(Number(row.price_adjustment_input));
              if (!isNaN(n)) out.price_adjustment = n;
            }
            const arah = (row.rounding_direction_input || '').toString().trim().toLowerCase();
            if (arah === 'ke atas' || arah === 'up') out.rounding_direction = 'up';
            else if (arah === 'ke bawah' || arah === 'down') out.rounding_direction = 'down';
            return out;
          });
          const res = await api.bulkImportRecipes(normalizedRows);
          if (res.success > 0) refreshData();
          return res;
        }}
        expectedColumns={[
          { key: 'recipe_code', label: 'KODE MENU', required: false, type: 'string', description: 'Kode/ID resep (opsional) — dipakai untuk pencocokan otomatis di POS Terminal & integrasi backend lain. Kosongkan untuk resep lama tanpa kode.', sample: 'RCP-0001' },
          { key: 'menu_name', label: 'NAMA MENU', required: true, type: 'string', description: 'Nama menu (harus sama persis dengan di POS)', sample: 'Ice Caramel Latte' },
          { key: 'category', label: 'KATEGORI', required: false, type: 'string', description: 'Kategori menu: KOPI/NON-KOPI/TEA/MOCKTAIL/JUICE/BEER', sample: 'KOPI' },
          { key: 'fix_cost_pct_input', label: 'FIX COST %', required: false, type: 'string', description: 'Fix Cost % khusus resep ini, contoh: 5 untuk 5%. Kosongkan untuk pakai Overhead % tenant (Pengaturan > Maintenance).', sample: 5 },
          { key: 'food_cost_pct_input', label: 'FOOD COST % TARGET', required: false, type: 'string', description: 'Target Food Cost %, contoh: 30 untuk 30%. Kalau diisi dan HARGA JUAL dikosongkan, harga jual dihitung & dibulatkan otomatis dari target ini.', sample: 30 },
          { key: 'rounding_direction_input', label: 'ARAH PEMBULATAN', required: false, type: 'string', description: '"ke bawah" atau "ke atas" (default: ke bawah). Cuma dipakai kalau FOOD COST % TARGET diisi.', sample: 'ke bawah' },
          { key: 'price_adjustment_input', label: 'PENYESUAIAN MANUAL', required: false, type: 'string', description: 'Penyesuaian harga hasil hitung otomatis dalam Rupiah, +/- (opsional).', sample: '' },
          { key: 'selling_price', label: 'HARGA JUAL (OPSIONAL)', labels: ['HARGA JUAL (OPSIONAL)', 'HARGA JUAL'], required: false, type: 'number', description: 'Harga jual manual (opsional). Kosongkan kalau mau harga dihitung otomatis dari FOOD COST % TARGET.', sample: '' },
          { key: 'kode_bahan_1', label: 'KODE BAHAN 1', required: false, type: 'string', description: 'Kode/SKU bahan baku 1 (lihat sheet Materials) — kalau diisi, dipakai untuk mencocokkan bahan, bukan nama.', sample: 'MTR-0001' },
          { key: 'bahan_1', label: 'BAHAN 1', required: false, type: 'string', description: 'Nama bahan baku 1 (dipakai kalau KODE BAHAN 1 kosong)', sample: 'Espresso Bean' },
          { key: 'qty_1', label: 'QTY 1', required: false, type: 'number', description: 'Jumlah bahan baku 1', sample: 36 },
          { key: 'kode_bahan_2', label: 'KODE BAHAN 2', required: false, type: 'string', description: 'Kode/SKU bahan baku 2', sample: '' },
          { key: 'bahan_2', label: 'BAHAN 2', required: false, type: 'string', description: 'Nama bahan baku 2', sample: 'Fresh Milk' },
          { key: 'qty_2', label: 'QTY 2', required: false, type: 'number', description: 'Jumlah bahan baku 2', sample: 150 },
          { key: 'kode_bahan_3', label: 'KODE BAHAN 3', required: false, type: 'string', description: 'Kode/SKU bahan baku 3', sample: '' },
          { key: 'bahan_3', label: 'BAHAN 3', required: false, type: 'string', description: 'Nama bahan baku 3', sample: 'Caramel Syrup' },
          { key: 'qty_3', label: 'QTY 3', required: false, type: 'number', description: 'Jumlah bahan baku 3', sample: 20 },
          // BAHAN 4-10 / QTY 4-10: api.bulkImportRecipes already reads up to 10 ingredient
          // pairs from the row object, but this list previously stopped at 3, so any
          // ingredient past slot 3 was silently dropped before it ever reached the API.
          { key: 'kode_bahan_4', label: 'KODE BAHAN 4', required: false, type: 'string', description: 'Kode/SKU bahan baku 4', sample: '' },
          { key: 'bahan_4', label: 'BAHAN 4', required: false, type: 'string', description: 'Nama bahan baku 4', sample: '' },
          { key: 'qty_4', label: 'QTY 4', required: false, type: 'number', description: 'Jumlah bahan baku 4', sample: '' },
          { key: 'kode_bahan_5', label: 'KODE BAHAN 5', required: false, type: 'string', description: 'Kode/SKU bahan baku 5', sample: '' },
          { key: 'bahan_5', label: 'BAHAN 5', required: false, type: 'string', description: 'Nama bahan baku 5', sample: '' },
          { key: 'qty_5', label: 'QTY 5', required: false, type: 'number', description: 'Jumlah bahan baku 5', sample: '' },
          { key: 'kode_bahan_6', label: 'KODE BAHAN 6', required: false, type: 'string', description: 'Kode/SKU bahan baku 6', sample: '' },
          { key: 'bahan_6', label: 'BAHAN 6', required: false, type: 'string', description: 'Nama bahan baku 6', sample: '' },
          { key: 'qty_6', label: 'QTY 6', required: false, type: 'number', description: 'Jumlah bahan baku 6', sample: '' },
          { key: 'kode_bahan_7', label: 'KODE BAHAN 7', required: false, type: 'string', description: 'Kode/SKU bahan baku 7', sample: '' },
          { key: 'bahan_7', label: 'BAHAN 7', required: false, type: 'string', description: 'Nama bahan baku 7', sample: '' },
          { key: 'qty_7', label: 'QTY 7', required: false, type: 'number', description: 'Jumlah bahan baku 7', sample: '' },
          { key: 'kode_bahan_8', label: 'KODE BAHAN 8', required: false, type: 'string', description: 'Kode/SKU bahan baku 8', sample: '' },
          { key: 'bahan_8', label: 'BAHAN 8', required: false, type: 'string', description: 'Nama bahan baku 8', sample: '' },
          { key: 'qty_8', label: 'QTY 8', required: false, type: 'number', description: 'Jumlah bahan baku 8', sample: '' },
          { key: 'kode_bahan_9', label: 'KODE BAHAN 9', required: false, type: 'string', description: 'Kode/SKU bahan baku 9', sample: '' },
          { key: 'bahan_9', label: 'BAHAN 9', required: false, type: 'string', description: 'Nama bahan baku 9', sample: '' },
          { key: 'qty_9', label: 'QTY 9', required: false, type: 'number', description: 'Jumlah bahan baku 9', sample: '' },
          { key: 'kode_bahan_10', label: 'KODE BAHAN 10', required: false, type: 'string', description: 'Kode/SKU bahan baku 10', sample: '' },
          { key: 'bahan_10', label: 'BAHAN 10', required: false, type: 'string', description: 'Nama bahan baku 10', sample: '' },
          { key: 'qty_10', label: 'QTY 10', required: false, type: 'number', description: 'Jumlah bahan baku 10', sample: '' }
        ]}
      />

      {showPullBranchModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-[var(--border)] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)] m-0">Tarik Menu dari Cabang</h3>
                <p className="text-xs text-[var(--text-secondary)] m-0 mt-0.5">
                  Salin menu dan harga ke {activeBranch?.name || 'cabang aktif'}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPullBranchModal(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmPullRecipes} className="p-5 flex-1 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="form-label block mb-1 text-xs font-semibold">Cabang Sumber</label>
                  <select
                    className="form-control w-full text-xs py-2 px-2.5"
                    value={pullSourceBranchId}
                    onChange={(e) => {
                      setPullSourceBranchId(e.target.value);
                      loadSourceBranchRecipes(e.target.value);
                    }}
                  >
                    {otherBranches.map(b => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="form-label block mb-1 text-xs font-semibold">Jika Menu Sudah Ada</label>
                  <select
                    className="form-control w-full text-xs py-2 px-2.5"
                    value={pullConflictMode}
                    onChange={(e) => setPullConflictMode(e.target.value)}
                  >
                    <option value="SKIP">Lewati menu sama</option>
                    <option value="OVERWRITE">Timpa harga & resep</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Daftar Menu ({pullSelectedIds.length}/{pullSourceRecipes.length})
                  </span>
                  {pullSourceRecipes.length > 0 && (
                    <button
                      type="button"
                      className="text-xs font-semibold text-[var(--accent)] bg-transparent border-0 cursor-pointer p-0"
                      onClick={() => {
                        if (pullSelectedIds.length === pullSourceRecipes.length) setPullSelectedIds([]);
                        else setPullSelectedIds(pullSourceRecipes.map(r => r.id));
                      }}
                    >
                      {pullSelectedIds.length === pullSourceRecipes.length ? 'Batal Pilih' : 'Pilih Semua'}
                    </button>
                  )}
                </div>

                {loadingPullRecipes ? (
                  <div className="py-8 text-center text-xs text-[var(--text-muted)]">Memuat menu cabang...</div>
                ) : pullSourceRecipes.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border)] rounded-lg">
                    Belum ada resep menu di cabang sumber.
                  </div>
                ) : (
                  <div className="border border-[var(--border)] rounded-lg max-h-[260px] overflow-y-auto divide-y divide-[var(--border)]">
                    {pullSourceRecipes.map(sr => {
                      const alreadyExists = recipes.some(
                        r => String(r.menu_name || '').trim().toLowerCase() === String(sr.menu_name || '').trim().toLowerCase()
                      );
                      const checked = pullSelectedIds.includes(sr.id);
                      return (
                        <label
                          key={sr.id}
                          className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs cursor-pointer hover:bg-[var(--bg-tertiary)]/50"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setPullSelectedIds(prev =>
                                  prev.includes(sr.id) ? prev.filter(id => id !== sr.id) : [...prev, sr.id]
                                );
                              }}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-[var(--text-primary)] truncate">{sr.menu_name}</div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {sr.category || '-'} · {alreadyExists ? 'Sudah ada di cabang ini' : 'Menu baru'}
                              </div>
                            </div>
                          </div>
                          <div className="font-mono tabular-nums font-bold text-[var(--text-primary)] shrink-0">
                            {formatIDR(sr.selling_price || 0)}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  className="btn btn-secondary text-xs px-3.5 py-2"
                  onClick={() => setShowPullBranchModal(false)}
                  disabled={submittingPull}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="btn btn-primary text-xs px-4 py-2"
                  disabled={submittingPull || pullSelectedIds.length === 0}
                >
                  {submittingPull ? 'Menyalin...' : `Salin ${pullSelectedIds.length} Menu`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

export default function Recipes(props) {
  return <ErrorBoundary><RecipesInner {...props} /></ErrorBoundary>;
}