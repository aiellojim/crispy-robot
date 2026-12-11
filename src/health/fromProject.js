// App 狀態裡的專案（dbToUi 的格式）→ 健康度。首頁與跨專案總覽共用。
import { projectHealth, calFromRows, taskForHealth } from '../../supabase/functions/_shared/health.js';
import { batchStatus } from '../../supabase/functions/_shared/checklist.js';

/**
 * @param {object} proj  dbToUi 的專案（含 info、basicChecked、faqChecked、batch2Checked、tasks）
 * @param {{ today:string, calRows?:{region:string,day:string,kind:string}[], nwdRows?:{project_id:string,day:string,kind:string}[] }} ctx
 */
export function healthOfProject(proj, { today, calRows = [], nwdRows = [] }) {
  const { products = [], integrations = [], region = '' } = proj.info || {};
  const cal = calFromRows(
    calRows.filter((r) => r.region === region),
    nwdRows.filter((r) => r.project_id === proj.id),
  );
  const batches = batchStatus(products, integrations, { basic: proj.basicChecked, faq: proj.faqChecked, batch2: proj.batch2Checked });
  return projectHealth({ today, info: proj.info, batches, tasks: (proj.tasks || []).map(taskForHealth), cal });
}

export const HEALTH_STYLE = {
  red:    { label: '紅燈', dot: '#E5484D' },
  yellow: { label: '黃燈', dot: '#F5A524' },
  green:  { label: '綠燈', dot: '#30A46C' },
};
