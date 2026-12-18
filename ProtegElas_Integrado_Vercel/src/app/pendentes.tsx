// Tela de pendências da adm: é aqui que ela verá os pedidos de cadastro de pesquisadoras aguardando pela aprovação. Com isso, retiramos o código de acesso sem colocar em risco a segurança e a privacidade do app

import {
  SpaceGrotesk_700Bold,
  useFonts,
} from '@expo-google-fonts/space-grotesk';

import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Pendente,
  aprovarPesquisadora,
  lerAdmin,
  lerToken,
  listarPendentes,
  recusarPesquisadora,
} from '../services/api';

const COLORS = {
  lavender: '#D9C6EE',
  purple: '#6B2A85',
  button: '#B08BD0',
  cream: '#FFF1DC',
  white: '#FFFFFF',
  text: '#3C2345',
  error: '#A52A2A',
};

function mensagemDeErro(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Algo deu errado. Tente novamente.';
}

function confirmar(mensagem: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(window.confirm(mensagem));
  }

  return new Promise((resolve) => {
    Alert.alert('Confirmar', mensagem, [
      { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Recusar', style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

export default function PendentesScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();

  const [autorizada, setAutorizada] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  const [ocupado, setOcupado] = useState<number | null>(null);

  const [fontsLoaded] = useFonts({ SpaceGrotesk_700Bold });

  useEffect(() => {
    let ativo = true;

    async function carregar() {
      try {
        const token = await lerToken();

        if (!token) {
          router.replace('/tela-login');
          return;
        }

        const admin = await lerAdmin();

        if (!admin) {
          router.replace('/painel');
          return;
        }

        if (ativo) setAutorizada(true);

        const lista = await listarPendentes();

        if (ativo) {
          setPendentes(lista);
          setErro('');
        }
      } catch (error) {
        const msg = mensagemDeErro(error);

        if (msg.startsWith('Sessão expirada')) {
          router.replace('/tela-login');
          return;
        }

        if (ativo) setErro(msg);
      } finally {
        if (ativo) setCarregando(false);
      }
    }

    carregar();

    return () => {
      ativo = false;
    };
  }, [router]);

  const decidir = async (pedido: Pendente, acao: 'aprovar' | 'recusar') => {
    if (ocupado !== null) return;

    if (acao === 'recusar') {
      const ok = await confirmar(
        `Recusar o pedido de ${pedido.email}? A conta será apagada.`
      );
      if (!ok) return;
    }

    try {
      setOcupado(pedido.id);
      setErro('');

      if (acao === 'aprovar') {
        await aprovarPesquisadora(pedido.id);
      } else {
        await recusarPesquisadora(pedido.id);
      }

      setPendentes((atual) => atual.filter((p) => p.id !== pedido.id));
    } catch (error) {
      const msg = mensagemDeErro(error);

      if (msg.startsWith('Sessão expirada')) {
        router.replace('/tela-login');
        return;
      }

      setErro(msg);
    } finally {
      setOcupado(null);
    }
  };

  if (!fontsLoaded || !autorizada) {
    return null;
  }

  const screenWidth = Platform.OS === 'web' ? Math.min(width, 760) : width;

  return (
    <View style={styles.webWrapper}>
      <StatusBar barStyle="light-content" />

      <SafeAreaView style={[styles.container, { width: screenWidth }]}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title}>Pedidos de cadastro</Text>
            <Text style={styles.subtitle}>
              Aprove apenas quem você conhece
            </Text>
          </View>

          <Pressable
            onPress={() => router.replace('/painel')}
            accessibilityRole="button"
            accessibilityLabel="Voltar ao painel"
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.backButtonText}>VOLTAR</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {carregando && (
            <View style={styles.messageBox}>
              <ActivityIndicator size="large" color={COLORS.purple} />
              <Text style={styles.messageText}>Carregando pedidos...</Text>
            </View>
          )}

          {erro !== '' && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{erro}</Text>
            </View>
          )}

          {!carregando && pendentes.length === 0 && erro === '' && (
            <View style={styles.messageBox}>
              <Text style={styles.messageTitle}>
                Nenhum pedido pendente
              </Text>
              <Text style={styles.messageText}>
                Novos pedidos de cadastro aparecerão aqui.
              </Text>
            </View>
          )}

          {pendentes.map((pedido) => {
            const emAndamento = ocupado === pedido.id;

            return (
              <View key={pedido.id} style={styles.card}>
                <Text style={styles.cardLabel}>E-mail</Text>
                <Text style={styles.cardEmail}>{pedido.email}</Text>

                <View style={styles.actions}>
                  <Pressable
                    onPress={() => decidir(pedido, 'aprovar')}
                    disabled={ocupado !== null}
                    accessibilityRole="button"
                    accessibilityLabel={`Aprovar ${pedido.email}`}
                    style={({ pressed }) => [
                      styles.approveButton,
                      pressed && styles.pressed,
                      ocupado !== null && styles.disabled,
                    ]}
                  >
                    {emAndamento ? (
                      <ActivityIndicator color={COLORS.white} />
                    ) : (
                      <Text style={styles.approveText}>APROVAR</Text>
                    )}
                  </Pressable>

                  <Pressable
                    onPress={() => decidir(pedido, 'recusar')}
                    disabled={ocupado !== null}
                    accessibilityRole="button"
                    accessibilityLabel={`Recusar ${pedido.email}`}
                    style={({ pressed }) => [
                      styles.refuseButton,
                      pressed && styles.pressed,
                      ocupado !== null && styles.disabled,
                    ]}
                  >
                    <Text style={styles.refuseText}>RECUSAR</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  webWrapper: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: '#E5E5E5',
  },

  container: {
    flex: 1,
    maxWidth: 760,
    backgroundColor: COLORS.cream,
  },

  header: {
    minHeight: 105,
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: COLORS.purple,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  headerText: {
    flex: 1,
  },

  title: {
    color: COLORS.white,
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 23,
  },

  subtitle: {
    color: COLORS.lavender,
    fontSize: 13,
    marginTop: 3,
  },

  backButton: {
    backgroundColor: COLORS.button,
    borderRadius: 10,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },

  backButtonText: {
    color: COLORS.white,
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 12,
  },

  pressed: {
    opacity: 0.8,
  },

  disabled: {
    opacity: 0.5,
  },

  content: {
    padding: 18,
    paddingBottom: 40,
  },

  messageBox: {
    minHeight: 180,
    borderRadius: 16,
    padding: 24,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },

  messageTitle: {
    color: COLORS.purple,
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 18,
    textAlign: 'center',
  },

  messageText: {
    color: COLORS.text,
    fontSize: 14,
    textAlign: 'center',
  },

  errorBox: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    backgroundColor: '#FFE7E7',
  },

  errorText: {
    color: COLORS.error,
    fontSize: 14,
  },

  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.lavender,
  },

  cardLabel: {
    color: '#735E78',
    fontSize: 12,
  },

  cardEmail: {
    color: COLORS.purple,
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 18,
    marginTop: 3,
  },

  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },

  approveButton: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: COLORS.purple,
    alignItems: 'center',
    justifyContent: 'center',
  },

  approveText: {
    color: COLORS.white,
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 14,
    letterSpacing: 1,
  },

  refuseButton: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.error,
    alignItems: 'center',
    justifyContent: 'center',
  },

  refuseText: {
    color: COLORS.error,
    fontFamily: 'SpaceGrotesk_700Bold',
    fontSize: 14,
    letterSpacing: 1,
  },
});