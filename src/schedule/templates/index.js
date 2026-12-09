// 標準範本登記處。新增範本：把 JSON 放進這個資料夾（由 scripts/template_xlsx_to_json.py 產生）並在這裡加一行 import。
// 範本格式與展開規則見 ../template.js；套用寫入見 ../templateApply.js。
import aca from './aca.json';

export const TEMPLATES = [aca];
