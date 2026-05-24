import { useRecentSearches } from '@/hooks/useRecentSearches';
import type { AppTheme } from '@/theme';
import { useTheme } from '@/theme';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

type Props = {
  visible:          boolean;
  onClose:          () => void;
  onSelectLocation: (lat: number, lon: number, name: string) => void;
  // Callback para iniciar navegación desde un resultado (muestra la SelectedPlaceCard)
  onNavigateTo?:    (lat: number, lon: number, name: string) => void;
  location?:        Location.LocationObject | null;
};

const CATEGORY_ICONS: Record<string, IoniconsName> = {
  Hoteles:     'bed-outline',
  Almuerzo:    'restaurant-outline',
  Gasolineras: 'water-outline',
  Motel:       'bed-outline',
  Cafeterías:  'cafe-outline',
};

type SearchResult = {
  place_id?:     string;
  display_name?: string;
  name?:         string;
  lat:           number | string;
  lon:           number | string;
  category?:     string;
};

export default function SearchModal({
  visible,
  onClose,
  onSelectLocation,
  onNavigateTo,
  location,
}: Props) {
  const { theme } = useTheme();
  const styles    = makeStyles(theme);
  const { t }     = useTranslation();

  const [query,   setQuery]   = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  const { recentSearches, saveSearch, removeSearch, clearAll } = useRecentSearches();

  // name → texto visible (traducido), category → key interna (NO traducir, se usa en CATEGORY_ICONS y handleSelect)
  const nearbyCategories = [
    { name: t('search.categories.Hoteles'),     category: 'Hoteles',     icon: 'bed-outline'        as IoniconsName },
    { name: t('search.categories.Almuerzo'),    category: 'Almuerzo',    icon: 'restaurant-outline' as IoniconsName },
    { name: t('search.categories.Gasolineras'), category: 'Gasolineras', icon: 'water-outline'      as IoniconsName },
    { name: t('search.categories.Motel'),       category: 'Motel',       icon: 'bed-outline'        as IoniconsName },
    { name: t('search.categories.Cafeterías'),  category: 'Cafeterías',  icon: 'cafe-outline'       as IoniconsName },
  ];

  const CATEGORY_QUERIES: Record<string, string> = {
    Hoteles:     'hotel',
    Almuerzo:    'restaurant',
    Gasolineras: 'fuel',
    Motel:       'motel',
    Cafeterías:  'cafe',
  };

  const handlePressCategory = async (category: string, name: string) => {
    setQuery(name);
    setLoading(true);

    const lat = location?.coords.latitude ?? 32.5149; // Fallback a Tijuana
    const lon = location?.coords.longitude ?? -117.0382;
    const term = CATEGORY_QUERIES[category] || category;

    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(term)}&lat=${lat}&lon=${lon}&format=json&addressdetails=1&limit=10`,
        {
          headers: {
            'User-Agent': 'AsphaltApp/1.0',
            'Accept':     'application/json',
          },
        }
      );

      if (!res.ok) {
        setResults([]);
        return;
      }

      const data = await res.json();
      const mapped = data.map((item: any) => ({
        ...item,
        category, // Inyectar categoría para el icono en la lista
      }));
      setResults(mapped);
    } catch (e) {
      console.log('Error buscando categoría:', e);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const searchLocation = async (text: string) => {
    setQuery(text);
    if (text.length < 3) { setResults([]); return; }
    setLoading(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(text)}&format=json&addressdetails=1&limit=10`,
        {
          headers: {
            'User-Agent': 'AsphaltApp/1.0', // Identicar quién eres
            'Accept':     'application/json', // Output JSON, no HTML
          },
        }
      );

      if (!res.ok) { // Errores: Si no va, se limpia y prosigue
        console.warn(`Nominatim error: ${res.status}`);
        setResults([]);
        return;
      }

      const data = await res.json();
      setResults(data);
    } catch (e) {
      console.log('Error buscando ubicación:', e);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSelect = (item: SearchResult) => {
    const name = item.display_name ?? item.name ?? 'Ubicación';

    // Guardar en recientes (solo si no es categoría de "Encuentra cerca")
    if (!item.category) {
      saveSearch({
        name,
        lat: Number(item.lat),
        lon: Number(item.lon),
      });
    }

    onSelectLocation(Number(item.lat), Number(item.lon), name);
    setQuery('');
    setResults([]);
    onClose();
  };

  // Manejar "Cómo llegar" — cierra el modal y muestra la SelectedPlaceCard en el mapa
  const handleNavigateTo = (item: SearchResult) => {
    const name = item.display_name ?? item.name ?? 'Ubicación';

    // Guardar en recientes
    if (!item.category) {
      saveSearch({
        name,
        lat: Number(item.lat),
        lon: Number(item.lon),
      });
    }

    // Centrar mapa en el destino
    onSelectLocation(Number(item.lat), Number(item.lon), name);

    // Notificar al padre para mostrar la SelectedPlaceCard
    onNavigateTo?.(Number(item.lat), Number(item.lon), name);

    setQuery('');
    setResults([]);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.overlay}>
        <View style={styles.container}>

          {/* Barra de búsqueda */}
          <View style={styles.header}>
            <Ionicons name="search" size={18} color={theme.colors.textSecondary} style={styles.searchIcon} />
            <TextInput
              placeholder={t('search.placeholder')}
              value={query}
              onChangeText={searchLocation}
              style={styles.input}
              autoFocus
              placeholderTextColor={theme.colors.inputPlaceholder}
              selectionColor={theme.colors.primary}
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => {
                  setQuery('');
                  setResults([]);
                }}
                style={{ padding: 6, marginRight: 4 }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close-circle" size={18} color={theme.colors.textSecondary} />
              </Pressable>
            )}
            <Pressable
              onPress={onClose}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <Text style={styles.cancelText}>{t('search.cancel')}</Text>
            </Pressable>
          </View>

          {loading && (
            <ActivityIndicator
              size="small"
              color={theme.colors.primary}
              style={{ marginVertical: theme.spacing.sm }}
            />
          )}

          {/* Lista */}
          <FlatList
            data={
              query.length > 0
                ? results
                : recentSearches.map(s => ({ name: s.name, lat: s.lat, lon: s.lon }))
            }
            keyExtractor={(item, index) => item.place_id ?? (item.name ?? '') + index}
            renderItem={({ item }) => (
              <View style={styles.resultRow}>
                <TouchableOpacity
                  style={styles.resultItem}
                  onPress={() => handleSelect(item)}
                  activeOpacity={0.7}
                >
                  <View style={styles.resultIcon}>
                    <Ionicons
                      name={item.category ? (CATEGORY_ICONS[item.category] ?? 'location-outline') : 'time-outline'}
                      size={18}
                      color={theme.colors.textSecondary}
                    />
                  </View>
                  <Text style={styles.resultText} numberOfLines={1}>
                    {item.display_name ?? item.name ?? 'Sin nombre'}
                  </Text>
                </TouchableOpacity>

                {/* Fila derecha: "Cómo llegar" (solo en resultados de búsqueda) + cerrar (solo en recientes) */}
                <View style={styles.resultActions}>
                  {/* Botón "Cómo llegar" — visible en resultados de búsqueda y recientes */}
                  {onNavigateTo && (
                    <TouchableOpacity
                      style={styles.navBtn}
                      onPress={() => handleNavigateTo(item)}
                      activeOpacity={0.75}
                    >
                      <Ionicons name="navigate-outline" size={13} color={theme.colors.primary} />
                      <Text style={styles.navBtnText}>{t('driving.howToGet')}</Text>
                    </TouchableOpacity>
                  )}

                  {/* Botón eliminar (solo visible en recientes) */}
                  {query.length === 0 && (
                    <Pressable
                      onPress={() => removeSearch(item.name ?? '')}
                      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                      style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
                    >
                      <Ionicons name="close" size={16} color={theme.colors.textSecondary} />
                    </Pressable>
                  )}
                </View>
              </View>
            )}
            ListHeaderComponent={
              query.length === 0 ? (
                <View>
                  {/* Header de Recientes con botón "Borrar todo" */}
                  {recentSearches.length > 0 && (
                    <View style={styles.sectionHeader}>
                      <Text style={styles.sectionTitle}>{t('search.recent')}</Text>
                      <Pressable
                        onPress={clearAll}
                        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
                      >
                        <Text style={styles.clearAllText}>{t('search.clearAll')}</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ) : null
            }
            ListEmptyComponent={
              query.length === 0 ? (
                <Text style={styles.emptyText}>{t('search.noRecent')}</Text>
              ) : null
            }
            keyboardShouldPersistTaps="handled"
          />

        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (theme: AppTheme) =>
  StyleSheet.create({
    overlay: {
      flex:            1,
      backgroundColor: theme.colors.overlay,
      justifyContent:  'flex-start',
    },
    container: {
      backgroundColor:      theme.colors.background,
      marginTop:            55,
      flex:                 1,
      borderTopLeftRadius:  theme.borderRadius.modal,
      borderTopRightRadius: theme.borderRadius.modal,
      paddingHorizontal:    theme.spacing.screenH,
      paddingTop:           theme.spacing[3.5],
    },
    header: {
      flexDirection:     'row',
      alignItems:        'center',
      backgroundColor:   theme.colors.inputBackground,
      borderRadius:      theme.borderRadius.input,
      borderWidth:       1,
      borderColor:       theme.colors.inputBorder,
      paddingHorizontal: theme.spacing[3],
      marginBottom:      theme.spacing[2.5],
    },
    searchIcon: {
      marginRight: theme.spacing.sm,
    },
    input: {
      flex:            1,
      ...theme.typography.styles.body,
      paddingVertical: theme.spacing[2.5],
      color:           theme.colors.text,
    },
    cancelText: {
      ...theme.typography.styles.captionMedium,
      color:           theme.colors.textSecondary,
      marginLeft:      theme.spacing.sm,
      paddingVertical: theme.spacing[2.5],
    },

    // Fila de resultado: texto + acciones 
    resultRow: {
      flexDirection:     'row',
      alignItems:        'center',
      borderBottomWidth: 0.5,
      borderBottomColor: theme.colors.divider,
    },
    resultItem: {
      flex:            1,
      flexDirection:   'row',
      alignItems:      'center',
      paddingVertical: theme.spacing[3],
    },
    resultActions: {
      flexDirection: 'row',
      alignItems:    'center',
      gap:           theme.spacing[2],
      paddingRight:  theme.spacing[1],
    },
    resultIcon: {
      width:           36,
      height:          36,
      borderRadius:    18,
      backgroundColor: theme.colors.surfaceSecondary,
      alignItems:      'center',
      justifyContent:  'center',
      marginRight:     theme.spacing[3],
    },
    resultText: {
      flex: 1,
      ...theme.typography.styles.caption,
      color: theme.colors.text,
    },

    // Botón "Cómo llegar" inline en cada resultado
    navBtn: {
      flexDirection:     'row',
      alignItems:        'center',
      gap:               4,
      backgroundColor:   theme.colors.primaryMuted,
      borderRadius:      theme.borderRadius.full,
      paddingVertical:   theme.spacing[1.5],
      paddingHorizontal: theme.spacing[2.5],
      borderWidth:       1,
      borderColor:       theme.colors.primaryBorder,
    },
    navBtnText: {
      fontSize:   11,
      fontWeight: '600',
      color:      theme.colors.primary,
    },

    sectionHeader: {
      flexDirection:  'row',
      justifyContent: 'space-between',
      alignItems:     'center',
      marginTop:      theme.spacing.md,
      marginBottom:   theme.spacing[2.5],
    },
    sectionTitle: {
      ...theme.typography.styles.overline,
      color:        theme.colors.textSecondary,
      marginTop:    theme.spacing.md,
      marginBottom: theme.spacing[2.5],
    },
    clearAllText: {
      ...theme.typography.styles.captionMedium,
      color: theme.colors.textSecondary,
    },
    emptyText: {
      ...theme.typography.styles.caption,
      color:     theme.colors.textSecondary,
      textAlign: 'center',
      marginTop: theme.spacing.lg,
    },
    categoryItem: {
      flexDirection:     'row',
      alignItems:        'center',
      backgroundColor:   theme.colors.surfaceTertiary,
      paddingVertical:   theme.spacing[2.5],
      paddingHorizontal: theme.spacing.md,
      borderRadius:      theme.borderRadius.full,
      marginRight:       theme.spacing[2.5],
      borderWidth:       1,
      borderColor:       theme.colors.primaryBorder,
      gap:               theme.spacing.sm,
    },
    categoryText: {
      ...theme.typography.styles.captionMedium,
      color: theme.colors.text,
    },
  });