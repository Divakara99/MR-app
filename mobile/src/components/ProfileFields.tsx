import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { colors, radius } from '@/lib/theme';

/** Label + text input with inline red validation hint. */
export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  required,
  error,
  multiline,
  keyboardType = 'default',
  editable = true,
  maxLength,
  autoCapitalize = 'sentences',
}: {
  label: string;
  value: string;
  onChangeText?: (t: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
  multiline?: boolean;
  keyboardType?: 'default' | 'phone-pad' | 'number-pad' | 'email-address';
  editable?: boolean;
  maxLength?: number;
  autoCapitalize?: 'none' | 'sentences' | 'words';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.req}> *</Text> : null}
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        keyboardType={keyboardType}
        editable={editable}
        maxLength={maxLength}
        autoCapitalize={autoCapitalize}
        multiline={multiline}
        style={[styles.input, multiline && styles.inputMultiline, !editable && styles.inputLocked, !!error && styles.inputError]}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

/** Prominent pill segmented control (e.g. Fresher | Experienced). */
export function Segmented({
  options,
  value,
  onChange,
  disabled,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((opt) => {
        const on = opt === value;
        return (
          <TouchableOpacity
            key={opt}
            disabled={disabled}
            onPress={() => onChange(opt)}
            activeOpacity={0.85}
            style={[styles.segment, on && styles.segmentOn, disabled && { opacity: 0.6 }]}
          >
            <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{opt}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Wrap-around multi-select chips (languages, etc.). */
export function ChipMulti({
  options,
  selected,
  onToggle,
}: {
  options: readonly string[];
  selected: string[];
  onToggle: (v: string) => void;
}) {
  return (
    <View style={styles.chips}>
      {options.map((opt) => {
        const on = selected.includes(opt);
        return (
          <TouchableOpacity
            key={opt}
            onPress={() => onToggle(opt)}
            activeOpacity={0.8}
            style={[styles.chip, on && styles.chipOn]}
          >
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{opt}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/**
 * Tap-to-open select that drops a wrapped list of option chips inline
 * (no nested modal) — used for Month / Year / single-choice fields.
 */
export function InlineSelect({
  label,
  options,
  value,
  onChange,
  placeholder = 'Select…',
  required,
  error,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.req}> *</Text> : null}
      </Text>
      <TouchableOpacity
        onPress={() => setOpen((o) => !o)}
        activeOpacity={0.8}
        style={[styles.selectBtn, open && styles.selectBtnOn, !!error && styles.inputError]}
      >
        <Text style={[styles.selectValue, !value && { color: '#94a3b8' }]} numberOfLines={1}>
          {value || placeholder}
        </Text>
        <Text style={styles.selectCaret}>{open ? '▲' : '▼'}</Text>
      </TouchableOpacity>
      {open ? (
        <ScrollView style={styles.selectScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          <View style={styles.chips}>
            {options.map((opt) => {
              const on = opt === value;
              return (
                <TouchableOpacity
                  key={opt}
                  onPress={() => {
                    onChange(opt);
                    setOpen(false);
                  }}
                  activeOpacity={0.8}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{opt}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

/** Read-only label/value row used inside the view-mode cards. */
export function ViewRow({ label, value, wide }: { label: string; value?: string; wide?: boolean }) {
  return (
    <View style={[styles.viewRow, wide && { flexBasis: '100%' }]}>
      <Text style={styles.viewLabel}>{label}</Text>
      <Text style={styles.viewValue} numberOfLines={2}>
        {value && value.trim() ? value : '—'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 5 },
  label: { fontSize: 12, fontWeight: '800', color: '#334155' },
  req: { color: colors.danger },
  input: {
    backgroundColor: colors.card,
    borderColor: '#cbd5e1',
    borderWidth: 1,
    borderRadius: radius.sm + 2,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.text,
  },
  inputMultiline: { minHeight: 88, textAlignVertical: 'top', fontSize: 14, lineHeight: 20 },
  inputLocked: { backgroundColor: '#f1f5f9', color: '#64748b' },
  inputError: { borderColor: colors.danger, borderWidth: 1.5 },
  error: { fontSize: 11.5, color: colors.danger, fontWeight: '700' },
  segmented: {
    flexDirection: 'row',
    backgroundColor: '#E8EEF6',
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 999,
    alignItems: 'center',
  },
  segmentOn: { backgroundColor: colors.primary },
  segmentText: { fontSize: 14.5, fontWeight: '800', color: colors.textMuted },
  segmentTextOn: { color: colors.white, fontWeight: '900' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    backgroundColor: colors.card,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  chipTextOn: { color: colors.white, fontWeight: '800' },
  selectBtn: {
    backgroundColor: colors.card,
    borderColor: '#cbd5e1',
    borderWidth: 1,
    borderRadius: radius.sm + 2,
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectBtnOn: { borderColor: colors.primary },
  selectValue: { flex: 1, fontSize: 14.5, fontWeight: '700', color: colors.text },
  selectCaret: { fontSize: 10.5, color: colors.primary, fontWeight: '900' },
  selectScroll: { maxHeight: 176, marginTop: 6 },
  viewRow: { flexGrow: 1, flexBasis: '46%', paddingVertical: 7 },
  viewLabel: { fontSize: 11, fontWeight: '800', color: colors.textMuted, letterSpacing: 0.3 },
  viewValue: { marginTop: 3, fontSize: 14, fontWeight: '700', color: colors.text, lineHeight: 19 },
});
