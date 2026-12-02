import { describe, expect, it } from 'vitest';
import { isTrackHost, parseTrackOrigin, trackPath } from './trackHost';

/** Host lacak (PRD F-04.1, L-83, P31.2). */
describe('parseTrackOrigin', () => {
  it('hanya https (atau localhost); jalur dan garis miring akhir dibuang', () => {
    expect(parseTrackOrigin('https://lacak.nuaraservice.my.id/')).toBe('https://lacak.nuaraservice.my.id');
    expect(parseTrackOrigin(' https://lacak.nuaraservice.my.id/x ')).toBe('https://lacak.nuaraservice.my.id');
    expect(parseTrackOrigin('http://localhost:5173')).toBe('http://localhost:5173');
    expect(parseTrackOrigin('http://lacak.nuaraservice.my.id')).toBeNull();
    expect(parseTrackOrigin('bukan url')).toBeNull();
    expect(parseTrackOrigin('')).toBeNull();
    expect(parseTrackOrigin(undefined)).toBeNull();
  });
});

describe('isTrackHost dan trackPath', () => {
  const lacak = 'https://lacak.nuaraservice.my.id';
  it('host lacak dikenali dari host env, bukan dari jalur', () => {
    expect(isTrackHost('lacak.nuaraservice.my.id', lacak)).toBe(true);
    expect(isTrackHost('app.nuaraservice.my.id', lacak)).toBe(false);
    expect(isTrackHost('lacak.nuaraservice.my.id', null)).toBe(false);
  });

  it('jalur kode: /<kode> di host lacak, /t/<kode> di host aplikasi', () => {
    expect(trackPath('7K3M9QXR2D', true)).toBe('/7K3M9QXR2D');
    expect(trackPath('7K3M9QXR2D', false)).toBe('/t/7K3M9QXR2D');
  });
});
