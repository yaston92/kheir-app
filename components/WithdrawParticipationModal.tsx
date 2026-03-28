import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const PRESET_REASONS = [
  'Empêchement de dernière minute',
  'Problème de transport',
  'Santé ou fatigue',
  'Conflit d’emploi du temps',
] as const;

const LABEL_OTHER = 'Autre';

type ReasonSelection =
  | (typeof PRESET_REASONS)[number]
  | typeof LABEL_OTHER
  | null;

type Props = {
  visible: boolean;
  missionTitle: string;
  onClose: () => void;
  /** Texte du motif (prédéfini ou saisi), envoyé dans la messagerie mission. */
  onConfirm: (reasonText: string) => Promise<void>;
  loading?: boolean;
};

export function WithdrawParticipationModal({
  visible,
  missionTitle,
  onClose,
  onConfirm,
  loading = false,
}: Props) {
  const [selectOpen, setSelectOpen] = useState(false);
  const [selection, setSelection] = useState<ReasonSelection>(null);
  const [otherText, setOtherText] = useState('');

  const resolvedMessage = useMemo(() => {
    if (selection === null) return '';
    if (selection === LABEL_OTHER) return otherText.trim();
    return selection;
  }, [selection, otherText]);

  const canConfirm = resolvedMessage.length > 0;

  useEffect(() => {
    if (!visible) {
      setSelectOpen(false);
      setSelection(null);
      setOtherText('');
    }
  }, [visible]);

  const pickReason = (value: ReasonSelection) => {
    setSelection(value);
    setSelectOpen(false);
    if (value !== LABEL_OTHER) setOtherText('');
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={loading ? undefined : onClose}
    >
      <KeyboardAvoidingView
        style={styles.keyboardRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.overlay}>
          <Pressable
            style={StyleSheet.absoluteFillObject}
            onPress={loading ? undefined : onClose}
          />
          <View style={styles.sheet}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetScroll}
            >
              <Text style={styles.title}>Annuler ma participation</Text>
              <Text style={styles.body}>
                Tu ne participeras plus à « {missionTitle} ».
              </Text>

              <Text style={styles.label}>Motif</Text>
              <Text style={styles.hint}>
                Indique pourquoi tu te retires. Ce motif sera transmis à
                l&apos;association dans la messagerie de la mission.
              </Text>

              <TouchableOpacity
                style={styles.selectTrigger}
                onPress={() => !loading && setSelectOpen((o) => !o)}
                disabled={loading}
                accessibilityRole="button"
                accessibilityLabel="Choisir un motif"
                accessibilityState={{ expanded: selectOpen }}
              >
                <Text
                  style={[
                    styles.selectTriggerText,
                    !selection && styles.selectPlaceholder,
                  ]}
                  numberOfLines={2}
                >
                  {selection === LABEL_OTHER
                    ? LABEL_OTHER
                    : selection ?? 'Choisir un motif…'}
                </Text>
                <Text style={styles.selectChevron}>{selectOpen ? '▲' : '▼'}</Text>
              </TouchableOpacity>

              {selectOpen ? (
                <View style={styles.selectMenu}>
                  {PRESET_REASONS.map((label) => (
                    <TouchableOpacity
                      key={label}
                      style={styles.selectItem}
                      onPress={() => pickReason(label)}
                      disabled={loading}
                    >
                      <Text style={styles.selectItemText}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity
                    style={styles.selectItem}
                    onPress={() => pickReason(LABEL_OTHER)}
                    disabled={loading}
                  >
                    <Text style={styles.selectItemText}>{LABEL_OTHER}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {selection === LABEL_OTHER ? (
                <>
                  <Text style={[styles.label, styles.labelSpaced]}>
                    Précise la raison
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Écris ton message…"
                    placeholderTextColor="#999999"
                    value={otherText}
                    onChangeText={setOtherText}
                    multiline
                    maxLength={500}
                    editable={!loading}
                  />
                </>
              ) : null}

              <View style={styles.actions}>
                <TouchableOpacity
                  style={[styles.btn, styles.btnSecondary]}
                  onPress={onClose}
                  disabled={loading}
                >
                  <Text style={styles.btnSecondaryText}>Retour</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.btn,
                    styles.btnDanger,
                    !canConfirm && styles.btnDangerDisabled,
                  ]}
                  onPress={() => void onConfirm(resolvedMessage)}
                  disabled={loading || !canConfirm}
                >
                  {loading ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text style={styles.btnDangerText}>
                      Confirmer l&apos;annulation
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  keyboardRoot: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    maxHeight: '85%',
  },
  sheetScroll: {
    paddingBottom: 8,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 8,
  },
  body: {
    fontSize: 15,
    color: '#444444',
    marginBottom: 16,
    lineHeight: 22,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333333',
    marginBottom: 4,
  },
  labelSpaced: {
    marginTop: 12,
  },
  hint: {
    fontSize: 13,
    color: '#666666',
    marginBottom: 8,
    lineHeight: 18,
  },
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#f5f5f5',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: '#e5e5e5',
    marginBottom: 8,
  },
  selectTriggerText: {
    flex: 1,
    fontSize: 15,
    color: '#000000',
    lineHeight: 22,
  },
  selectPlaceholder: {
    color: '#888888',
  },
  selectChevron: {
    fontSize: 12,
    color: '#666666',
  },
  selectMenu: {
    backgroundColor: '#fafafa',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e5e5e5',
    marginBottom: 12,
    overflow: 'hidden',
  },
  selectItem: {
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e5e5',
  },
  selectItemText: {
    fontSize: 15,
    color: '#111111',
    lineHeight: 22,
  },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#000000',
    minHeight: 88,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: '#e5e5e5',
    marginBottom: 16,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  btn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  btnSecondary: {
    backgroundColor: '#f0f0f0',
  },
  btnSecondaryText: {
    fontWeight: '600',
    fontSize: 15,
    color: '#333333',
  },
  btnDanger: {
    backgroundColor: '#EF4444',
  },
  btnDangerDisabled: {
    opacity: 0.45,
  },
  btnDangerText: {
    fontWeight: '600',
    fontSize: 14,
    color: '#ffffff',
    textAlign: 'center',
  },
});
