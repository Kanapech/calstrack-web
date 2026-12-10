import { useRecords } from '../state/useRecords';
import {
  activitiesCsv,
  downloadCsv,
  intakesCsv,
  recipesCsv,
  weightsCsv,
} from '../lib/csv';
import { Modal } from './ui';

/**
 * The export dialog: one CSV per dataset, each downloaded as its own file.
 * The numbers leave exactly as stored — the export is a data copy, not a
 * report — and a dataset with nothing in it simply has no file to give.
 */
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const { intakes, activities, weights, recipes } = useRecords();
  const datasets = [
    {
      label: 'Intakes',
      file: 'calstrack-intakes.csv',
      count: intakes.length,
      build: () => intakesCsv(intakes),
    },
    {
      label: 'Activities',
      file: 'calstrack-activities.csv',
      count: activities.length,
      build: () => activitiesCsv(activities),
    },
    {
      label: 'Weights',
      file: 'calstrack-weights.csv',
      count: weights.length,
      build: () => weightsCsv(weights),
    },
    {
      label: 'Recipes',
      file: 'calstrack-recipes.csv',
      count: recipes.length,
      build: () => recipesCsv(recipes),
    },
  ];

  return (
    <Modal title="Export CSV" onClose={onClose}>
      <p className="muted small">
        One file per dataset, values exactly as stored — handy as a backup or
        a first step into a spreadsheet.
      </p>
      <div className="export-list">
        {datasets.map((d) => (
          <div className="export-row" key={d.label}>
            <span className="export-name">{d.label}</span>
            <span className="muted small">
              {d.count} {d.count === 1 ? 'record' : 'records'}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={d.count === 0}
              onClick={() => downloadCsv(d.file, d.build())}
            >
              Download
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}