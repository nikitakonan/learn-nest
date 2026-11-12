import { toNumber } from './to-number';

describe('toNumber', () => {
  it.each([
    ['43.25', 43.25],
    ['-79.87', -79.87],
    ['0', 0],
    [12, 12],
  ])('converts %j to %j', (value, expected) => {
    expect(toNumber({ value })).toBe(expected);
  });

  it.each(['', null, undefined])(
    'treats %j as missing rather than 0',
    (value) => {
      expect(toNumber({ value })).toBeUndefined();
    },
  );

  it('turns non-numeric text into NaN, for the validators to reject', () => {
    expect(toNumber({ value: 'abc' })).toBeNaN();
  });
});
