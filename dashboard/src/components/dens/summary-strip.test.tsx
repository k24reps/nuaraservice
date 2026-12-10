import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SummaryStrip } from './summary-strip';

describe('SummaryStrip hint (L-95)', () => {
  it('hint jadi tooltip sel; label tetap terbaca sendiri', () => {
    render(
      <SummaryStrip
        label="Ringkasan servis"
        items={[
          { label: 'Selesai', hint: 'Selesai dikerjakan, termasuk yang sudah dibayar lunas', value: 4 },
          { label: 'Semua Tiket', value: 9 },
        ]}
      />,
    );
    const done = screen.getByText('Selesai').closest('div');
    expect(done).toHaveAttribute('title', 'Selesai dikerjakan, termasuk yang sudah dibayar lunas');
    expect(screen.getByText('Semua Tiket').closest('div')).not.toHaveAttribute('title');
  });

  it('sel yang bisa diketuk juga membawa hint', () => {
    render(
      <SummaryStrip
        label="Ringkasan"
        items={[{ label: 'Dikerjakan', hint: 'Sudah diterima dan belum selesai dikerjakan', value: 3, onSelect: () => {} }]}
      />,
    );
    expect(screen.getByRole('button', { name: /Dikerjakan/ })).toHaveAttribute(
      'title',
      'Sudah diterima dan belum selesai dikerjakan',
    );
  });

  it('strip campuran (sebagian sel bisa diketuk): sel biasa juga membawa hint', () => {
    render(
      <SummaryStrip
        label="Ringkasan stok"
        items={[
          { label: 'Menipis', value: 2, onSelect: () => {} },
          { label: 'Nilai Stok', hint: 'Jumlah stok dikali harga beli', value: 'Rp 13.790.000' },
        ]}
      />,
    );
    expect(screen.getByText('Nilai Stok').closest('div')).toHaveAttribute('title', 'Jumlah stok dikali harga beli');
    expect(screen.getByRole('button', { name: /Menipis/ })).not.toHaveAttribute('title');
  });
});
