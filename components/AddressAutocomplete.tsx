import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import {
  searchFrenchAddresses,
  type BanAddressResult,
} from '@/lib/ban-address';

type Props = {
  label: string;
  /** Texte du champ (souvent la rue / la recherche en cours) */
  value: string;
  onChangeText: (text: string) => void;
  /** Appelé quand l'utilisateur choisit une suggestion (rue + CP + ville + coords) */
  onSelect: (result: BanAddressResult) => void;
  placeholder?: string;
  inputStyle?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
};

export function AddressAutocomplete({
  label,
  value,
  onChangeText,
  onSelect,
  placeholder = 'Tape pour chercher une adresse en France…',
  inputStyle,
  containerStyle,
}: Props) {
  const [suggestions, setSuggestions] = useState<BanAddressResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  /** Pas de recherche ni de liste tant que l’utilisateur n’a pas focalisé le champ (évite l’ouverture au chargement avec une adresse déjà remplie). */
  const [isFocused, setIsFocused] = useState(false);
  const blurClearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (blurClearTimer.current) clearTimeout(blurClearTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!isFocused) {
      setSuggestions([]);
      setLoading(false);
      setOpen(false);
      return;
    }

    const q = value.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setLoading(false);
      setOpen(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const t = setTimeout(() => {
      void (async () => {
        const res = await searchFrenchAddresses(q, 8);
        if (cancelled) return;
        setSuggestions(res);
        setLoading(false);
        setOpen(res.length > 0);
      })();
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [value, isFocused]);

  return (
    <View style={[styles.wrap, containerStyle]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, inputStyle]}
        placeholder={placeholder}
        placeholderTextColor="#999999"
        value={value}
        onChangeText={onChangeText}
        onFocus={() => {
          if (blurClearTimer.current) {
            clearTimeout(blurClearTimer.current);
            blurClearTimer.current = null;
          }
          setIsFocused(true);
        }}
        onBlur={() => {
          blurClearTimer.current = setTimeout(() => {
            setIsFocused(false);
            blurClearTimer.current = null;
          }, 220);
        }}
        autoCorrect={false}
        autoCapitalize="sentences"
      />
      <Text style={styles.hint}>
        Suggestions officielles France (Base Adresse Nationale). Choisis une
        ligne pour remplir rue, code postal et ville.
      </Text>

      {loading && (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color="#6366F1" />
          <Text style={styles.loadingText}>Recherche…</Text>
        </View>
      )}

      {open && suggestions.length > 0 && (
        <View style={styles.dropdown}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            style={styles.dropdownScroll}
          >
            {suggestions.map((s, index) => (
              <TouchableOpacity
                key={`${s.id}-${index}`}
                style={styles.suggestionItem}
                activeOpacity={0.65}
                onPress={() => {
                  if (blurClearTimer.current) {
                    clearTimeout(blurClearTimer.current);
                    blurClearTimer.current = null;
                  }
                  onSelect(s);
                  setOpen(false);
                  setSuggestions([]);
                  setIsFocused(false);
                  Keyboard.dismiss();
                }}
              >
                <Text style={styles.suggestionText}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: 4,
    zIndex: 10,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
    color: '#222222',
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    marginBottom: 6,
    color: '#000000',
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  hint: {
    fontSize: 12,
    color: '#666666',
    lineHeight: 16,
    marginBottom: 8,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  loadingText: {
    fontSize: 13,
    color: '#6366F1',
    marginLeft: 8,
  },
  dropdown: {
    maxHeight: 220,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    marginBottom: 12,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
  },
  dropdownScroll: {
    maxHeight: 220,
  },
  suggestionItem: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eeeeee',
  },
  suggestionText: {
    fontSize: 15,
    color: '#111111',
    lineHeight: 20,
  },
});
