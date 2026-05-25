import { searchPlaces } from '@/services/geocodingService';
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

type SearchResult = {
  place_id?:     string;
  display_name?: string;
  name?:         string;
  lat:           string | number;
  lon:           string | number;
};

interface Props {
  visible:       boolean;
  onClose:       () => void;
  onStart:       (lat: number, lon: number, name: string) => void;
  /** Iniciar modo conducción sin destino (modo libre) */
  onStartFree?:  () => void;
  location?:     Location.LocationObject | null;
  preselected?:  { lat: number; lon: number; name: string } | null;
}

export default function DrivingDestinationModal({
  visible,
  onClose,
  onStart,
  onStartFree,
  location,
  preselected,
}: Props) {
  const { theme } = useTheme();
  const styles    = makeStyles(theme);
  const { t }     = useTranslation();

  const [query,    setQuery]    = useState('');
  const [results,  setResults]  = useState<SearchResult[]>([]);
  const [loading,  setLoading]  = useState(false);
  const [selected, setSelected] = useState<{ lat: number; lon: number; name: string } | null>(null);

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (preselected && visible) {
      setSelected(preselected);
      setQuery(preselected.name.split(',')[0]);
      setResults([]);
    }
  }, [preselected, visible]);

  useEffect(() => {
    if (!visible) {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      setQuery('');
      setResults([]);
      setSelected(null);
    }
  }, [visible]);

  const handleChangeText = (text: string) => {
    setQuery(text);
    setSelected(null);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    if (text.length < 2) { setResults([]); return; }

    setLoading(true);
    debounceTimer.current = setTimeout(async () => {
      try {
        const data = await searchPlaces(text, {
          limit: 8,
          lat:   location?.coords.latitude,
          lon:   location?.coords.longitude,
        });
        setResults(data as SearchResult[]);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 700);
  };

  const handleSelectResult = (item: SearchResult) => {
    const name = item.display_name ?? (item as any).name ?? t('driving.defaultDestination');
    setSelected({ lat: Number(item.lat), lon: Number(item.lon), name });
    setQuery(name.split(',')[0]);
    setResults([]);
    Keyboard.dismiss();
  };

  const handleStart = () => {
    if (!selected) return;
    onStart(selected.lat, selected.lon, selected.name);
  };

  const handleStartFree = () => {
    onStartFree?.();
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
      testID="modal-destination"
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>

          <Text style={styles.title}>{t('driving.destinationTitle')}</Text>

          {/* Input búsqueda */}
          <View style={[styles.inputRow, selected && styles.inputRowSelected]}>
            <Ionicons
              name={selected ? 'checkmark-circle' : 'location-outline'}
              size={18}
              color={selected ? '#4CAF50' : theme.colors.textSecondary}
            />
            <TextInput
              style={styles.input}
              placeholder={t('driving.destinationPlaceholder')}
              placeholderTextColor={theme.colors.inputPlaceholder}
              value={query}
              onChangeText={handleChangeText}
              autoFocus={!preselected}
              selectionColor={theme.colors.primary}
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => {
                  if (debounceTimer.current) clearTimeout(debounceTimer.current);
                  setQuery('');
                  setResults([]);
                  setSelected(null);
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
              </Pressable>
            )}
          </View>

          {loading && (
            <ActivityIndicator
              size="small"
              color={theme.colors.primary}
              style={{ marginTop: theme.spacing[2] }}
            />
          )}

          {/* Resultados */}
          {results.length > 0 && (
            <FlatList
              data={results}
              keyExtractor={(item, idx) => (item as any).place_id ?? String(idx)}
              style={styles.resultsList}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.resultItem}
                  onPress={() => handleSelectResult(item)}
                  activeOpacity={0.7}
                >
                  <Ionicons name="location-outline" size={15} color={theme.colors.textSecondary} />
                  <View style={styles.resultTextBlock}>
                    {(item as any).name && (item as any).name !== item.display_name && (
                      <Text style={styles.resultName} numberOfLines={1}>
                        {(item as any).name}
                      </Text>
                    )}
                    <Text style={styles.resultText} numberOfLines={2}>
                      {item.display_name}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}
            />
          )}

          {/* Botón Comenzar con destino */}
          <TouchableOpacity
            style={[styles.startBtn, !selected && styles.startBtnDisabled]}
            onPress={handleStart}
            disabled={!selected}
            activeOpacity={0.85}
          >
            <Ionicons
              name="navigate"
              size={18}
              color={selected ? '#fff' : theme.colors.textSecondary}
            />
            <Text style={[styles.startBtnText, !selected && styles.startBtnTextDisabled]}>
              {t('driving.startButton')}
            </Text>
          </TouchableOpacity>

          {/* Divisor */}
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>{t('common.or') ?? 'o'}</Text>
            <View style={styles.dividerLine} />
          </View>

          {/* Botón Conducir sin destino */}
          <TouchableOpacity
            style={styles.freeBtn}
            onPress={handleStartFree}
            activeOpacity={0.85}
          >
            <Ionicons name="car-outline" size={18} color={theme.colors.primary} />
            <Text style={styles.freeBtnText}>
              {t('driving.startFree') ?? 'Conducir sin destino'}
            </Text>
          </TouchableOpacity>

        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      flex:            1,
      backgroundColor: theme.colors.overlay,
      justifyContent:  'center',
      alignItems:      'center',
      padding:         theme.spacing.screenH,
    },
    card: {
      backgroundColor: theme.colors.surface,
      borderRadius:    theme.borderRadius.modal,
      padding:         theme.spacing[5],
      width:           '100%',
      gap:             theme.spacing[3],
      ...theme.shadows.xl,
    },
    title: {
      ...theme.typography.styles.h3,
      color: theme.colors.text,
    },
    inputRow: {
      flexDirection:     'row',
      alignItems:        'center',
      gap:               theme.spacing[2],
      backgroundColor:   theme.colors.inputBackground,
      borderRadius:      theme.borderRadius.input,
      borderWidth:       1,
      borderColor:       theme.colors.inputBorder,
      paddingHorizontal: theme.spacing[3],
      paddingVertical:   theme.spacing[2.5],
    },
    inputRowSelected: {
      borderColor: '#4CAF50',
    },
    input: {
      flex:  1,
      color: theme.colors.text,
      ...theme.typography.styles.body,
    },
    resultsList: {
      maxHeight:    220,
      borderRadius: theme.borderRadius.md,
      borderWidth:  1,
      borderColor:  theme.colors.border,
      overflow:     'hidden',
    },
    resultItem: {
      flexDirection:     'row',
      alignItems:        'flex-start',
      gap:               theme.spacing[2],
      padding:           theme.spacing[3],
      borderBottomWidth: 0.5,
      borderBottomColor: theme.colors.divider,
    },
    resultTextBlock: {
      flex: 1,
      gap:  2,
    },
    resultName: {
      ...theme.typography.styles.caption,
      color:      theme.colors.text,
      fontWeight: '600',
    },
    resultText: {
      flex: 1,
      ...theme.typography.styles.caption,
      color: theme.colors.textSecondary,
    },

    // Botón principal — con destino
    startBtn: {
      flexDirection:   'row',
      alignItems:      'center',
      justifyContent:  'center',
      gap:             theme.spacing[2],
      backgroundColor: theme.colors.primary,
      borderRadius:    theme.borderRadius.full,
      paddingVertical: theme.spacing[3.5],
      marginTop:       theme.spacing[1],
    },
    startBtnDisabled: {
      backgroundColor: theme.colors.surfaceSecondary,
    },
    startBtnText: {
      ...theme.typography.styles.captionMedium,
      color:      '#fff',
      fontWeight: '600',
    },
    startBtnTextDisabled: {
      color: theme.colors.textSecondary,
    },

    // Divisor "o"
    dividerRow: {
      flexDirection: 'row',
      alignItems:    'center',
      gap:           theme.spacing[2],
    },
    dividerLine: {
      flex:            1,
      height:          1,
      backgroundColor: theme.colors.divider,
    },
    dividerText: {
      ...theme.typography.styles.caption,
      color: theme.colors.textSecondary,
    },

    // Botón secundario — sin destino
    freeBtn: {
      flexDirection:     'row',
      alignItems:        'center',
      justifyContent:    'center',
      gap:               theme.spacing[2],
      borderWidth:       1.5,
      borderColor:       theme.colors.primaryBorder,
      borderRadius:      theme.borderRadius.full,
      paddingVertical:   theme.spacing[3],
      backgroundColor:   theme.colors.primaryMuted,
    },
    freeBtnText: {
      ...theme.typography.styles.captionMedium,
      color:      theme.colors.primary,
      fontWeight: '600',
    },
  });