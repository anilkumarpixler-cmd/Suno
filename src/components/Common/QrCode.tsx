import React, { useMemo } from 'react';
import { ImageSourcePropType, View } from 'react-native';
import { Image } from 'expo-image';
import qrcode from 'qrcode-generator';

// The encoder's own text → bytes keeps only Latin letters; UTF-8 so Hindi names scan right too.
qrcode.stringToBytes = (text: string) => Array.from(new TextEncoder().encode(text));

// White squares around the code: scanners need this margin ("quiet zone").
const QUIET_ZONE = 4;
const DARK = '#000000';
const LIGHT = '#FFFFFF';

type QrCodeProps = {
  /** The text inside the code (a contact card, a link…). */
  value: string;
  /** Outer size in points, the white margin included. */
  size: number;
  /** Optional picture in the middle (the code's high error correction still reads it). */
  logo?: ImageSourcePropType;
};

/**
 * A QR code drawn with plain Views (no SVG, so no native module / rebuild): each row of the code
 * is one line, and dark squares next to each other are one block. Always black on white, also in
 * dark mode, because scanners need dark on light.
 */
export const QrCode = ({ value, size, logo }: QrCodeProps) => {
  const rows = useMemo(() => {
    // 0: the smallest code that fits; 'H': ~30% can be covered (room for the logo).
    const qr = qrcode(0, 'H');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    // Each row as runs of [dark?, length].
    return Array.from({ length: count }, (_, row) => {
      const runs: Array<[boolean, number]> = [];
      for (let col = 0; col < count; col += 1) {
        const dark = qr.isDark(row, col);
        const last = runs[runs.length - 1];
        if (last && last[0] === dark) last[1] += 1;
        else runs.push([dark, 1]);
      }
      return runs;
    });
  }, [value]);

  const count = rows.length;
  // Whole points per square, so no hairline gaps between them; the rest is extra margin.
  const cell = Math.max(1, Math.floor(size / (count + QUIET_ZONE * 2)));
  const codeSize = cell * count;
  const logoSize = Math.round(codeSize * 0.22);

  return (
    <View
      style={{ width: size, height: size, backgroundColor: LIGHT, alignItems: 'center', justifyContent: 'center' }}
      accessible
      accessibilityRole="image"
      accessibilityLabel="QR code">
      <View style={{ width: codeSize, height: codeSize }}>
        {rows.map((runs, rowIndex) => (
          <View key={rowIndex} style={{ flexDirection: 'row', height: cell }}>
            {runs.map(([dark, length], runIndex) => (
              <View
                key={runIndex}
                style={{ width: length * cell, height: cell, backgroundColor: dark ? DARK : LIGHT }}
              />
            ))}
          </View>
        ))}
      </View>
      {logo ? (
        <View
          style={{
            position: 'absolute',
            width: logoSize + cell * 2,
            height: logoSize + cell * 2,
            borderRadius: Math.round(logoSize * 0.25),
            backgroundColor: LIGHT,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Image
            source={logo}
            style={{ width: logoSize, height: logoSize, borderRadius: Math.round(logoSize * 0.2) }}
            contentFit="contain"
          />
        </View>
      ) : null}
    </View>
  );
};
