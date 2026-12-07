import { useMemo } from 'react';
import { useStore } from './store';
import { decodeRows, type DecodedRecords } from '../lib/records';

/** Typed, decoded view of the store's rows. Re-decodes only when rows change. */
export function useRecords(): DecodedRecords {
  const { rows } = useStore();
  return useMemo(() => decodeRows(rows), [rows]);
}