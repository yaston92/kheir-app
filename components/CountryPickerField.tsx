import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';

import { COUNTRY_LABELS_REST_OF_WORLD } from '@/lib/countries-fr';

type CountryPickerFieldProps = {
  label: string;
  value: string;
  onChange: (country: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Par défaut : reste du monde (sans France). Utiliser `COUNTRY_LABELS_FR` si besoin. */
  countries?: readonly string[];
};

export function CountryPickerField({
  label,
  value,
  onChange,
  placeholder = 'Choisir un pays',
  disabled = false,
  countries = COUNTRY_LABELS_REST_OF_WORLD,
}: CountryPickerFieldProps) {
  const { height: windowHeight } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [keyboardBottomInset, setKeyboardBottomInset] = useState(0);

  useEffect(() => {
    if (!open) {
      setKeyboardBottomInset(0);
      return;
    }
    const showEvt =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvt, (e) => {
      setKeyboardBottomInset(e.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvt, () => {
      setKeyboardBottomInset(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [...countries];
    return countries.filter((c) => c.toLowerCase().includes(q));
  }, [query, countries]);

  const listMaxHeight = useMemo(() => {
    const chrome = 216;
    const available = windowHeight - keyboardBottomInset - chrome;
    const cap = Math.floor(windowHeight * 0.58);
    return Math.max(140, Math.min(cap, available));
  }, [windowHeight, keyboardBottomInset]);

  const display = value.trim() || '';

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        style={[styles.trigger, disabled && styles.triggerDisabled]}
        onPress={() => {
          if (!disabled) {
            setQuery('');
            setOpen(true);
          }
        }}
        activeOpacity={disabled ? 1 : 0.7}
        disabled={disabled}
      >
        <Text
          style={[styles.triggerText, !display && styles.triggerPlaceholder]}
          numberOfLines={1}
        >
          {display || placeholder}
        </Text>
        <Text style={styles.chevron}>▾</Text>
      </TouchableOpacity>

      <Modal
        visible={open}
        animationType="slide"
        transparent
        onRequestClose={() => {
          Keyboard.dismiss();
          setOpen(false);
        }}
      >
        <Pressable
          style={[
            styles.backdrop,
            keyboardBottomInset > 0 && {
              paddingBottom: keyboardBottomInset,
            },
          ]}
          onPress={() => {
            Keyboard.dismiss();
            setOpen(false);
          }}
        >
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.sheetTitle}>Pays</Text>
            <TextInput
              style={styles.search}
              placeholder="Rechercher…"
              placeholderTextColor="#999999"
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              autoCapitalize="none"
            />
            <FlatList
              data={filtered}
              keyExtractor={(item) => item}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={16}
              style={[styles.list, { height: listMaxHeight }]}
              contentContainerStyle={
                filtered.length === 0 ? styles.listEmpty : undefined
              }
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => {
                    Keyboard.dismiss();
                    onChange(item);
                    setOpen(false);
                    setQuery('');
                  }}
                  activeOpacity={0.65}
                >
                  <Text style={styles.rowText}>{item}</Text>
                </TouchableOpacity>
              )}
            />
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={() => {
                Keyboard.dismiss();
                setOpen(false);
                setQuery('');
              }}
            >
              <Text style={styles.cancelBtnText}>Fermer</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 4,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#222222',
    marginBottom: 8,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 16,
  },
  triggerDisabled: {
    opacity: 0.55,
  },
  triggerText: {
    flex: 1,
    fontSize: 16,
    color: '#000000',
  },
  triggerPlaceholder: {
    color: '#999999',
  },
  chevron: {
    fontSize: 16,
    color: '#555555',
    marginLeft: 8,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '78%',
    paddingBottom: 20,
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 12,
  },
  search: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    marginBottom: 12,
    color: '#000000',
  },
  list: {
    flexGrow: 1,
  },
  listEmpty: {
    flexGrow: 1,
  },
  row: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e5e5e5',
  },
  rowText: {
    fontSize: 16,
    color: '#111111',
  },
  cancelBtn: {
    marginTop: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#000000',
  },
});
