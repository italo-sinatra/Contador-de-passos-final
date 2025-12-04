import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, Alert, Animated } from 'react-native';
import { Accelerometer } from 'expo-sensors';
import { MaterialIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

// --- Constantes para Cálculos ---
// Fator de conversão (Valores mais realistas)
const DISTANCE_PER_STEP_KM = 0.00075; // 75 cm por passo (média)
const CALORIES_PER_STEP = 0.035;       // 0.035 kcal por passo (mais preciso)

// Constantes para algoritmo avançado de detecção de passos
const READING_BUFFER_SIZE = 15; // Últimas 15 leituras para análise (mais responsivo)
const STEP_THRESHOLD_OFFSET = 0.15; // Deslocamento acima da média para detectar pico (mais sensível)
const MIN_TIME_BETWEEN_STEPS = 550; // 550ms (tempo mínimo entre passos reais)

export default function StepCounterApp() {
  const [steps, setSteps] = useState(0);
  const [isCounting, setIsCounting] = useState(false);
  const [subscription, setSubscription] = useState(null);
  const [hasPermission, setHasPermission] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Animações
  const stepAnimation = useRef(new Animated.Value(1)).current;
  const buttonAnimation = useRef(new Animated.Value(1)).current;

  // Referências para melhor controle (algoritmo DSP)
  const readingBufferRef = useRef([]);
  const lastStepTime = useRef(Date.now());

  // --- Funções de Cálculo Melhoradas ---
  const calories = (steps * CALORIES_PER_STEP).toFixed(1);
  const distanceKm = (steps * DISTANCE_PER_STEP_KM).toFixed(2);

  // Carregar dados salvos e verificar permissões
  useEffect(() => {
    const initializeApp = async () => {
      try {
        // Carregar dados salvos
        const savedSteps = await AsyncStorage.getItem('stepCounter_steps');
        if (savedSteps) {
          setSteps(parseInt(savedSteps, 10));
        }

        // Verificar permissão do acelerômetro
        const { status } = await Accelerometer.getPermissionsAsync();
        if (status === 'granted') {
          setHasPermission(true);
        }
      } catch (error) {
        console.error('Erro ao inicializar app:', error);
      } finally {
        setIsLoading(false);
      }
    };
    initializeApp();
  }, []);

  // Salvar dados automaticamente
  useEffect(() => {
    const saveData = async () => {
      try {
        await AsyncStorage.setItem('stepCounter_steps', steps.toString());
      } catch (error) {
        console.error('Erro ao salvar dados:', error);
      }
    };
    saveData();
  }, [steps]);

  // Solicitar permissão apenas quando necessário
  const requestPermissions = async () => {
    try {
      const { status } = await Accelerometer.requestPermissionsAsync();
      if (status === 'granted') {
        setHasPermission(true);
        setError(null);
        return true;
      } else {
        setError('Permissão negada. O app precisa acessar o acelerômetro.');
        return false;
      }
    } catch (error) {
      setError('Erro ao solicitar permissão: ' + error.message);
      return false;
    }
  };

  // Configurar acelerômetro
  useEffect(() => {
    if (hasPermission) {
      Accelerometer.setUpdateInterval(60); // 60ms para melhor precisão
    }

    return () => {
      if (subscription) {
        subscription.remove();
      }
    };
  }, [hasPermission]);

 // Algoritmo corrigido para trabalhar com G-Force (1.0 = Gravidade)
  const detectStep = (magnitude) => {
    const currentTime = Date.now();

    // 1. Adicionar leitura atual ao buffer
    readingBufferRef.current.push(magnitude);
    
    // Manter o buffer do tamanho correto (remove o antigo se passar do limite)
    if (readingBufferRef.current.length > READING_BUFFER_SIZE) {
      readingBufferRef.current.shift();
    }

    // Só começa a analisar se tiver dados suficientes
    if (readingBufferRef.current.length < READING_BUFFER_SIZE) {
      return false;
    }

    // 2. Calcular média móvel (Baseline do movimento atual)
    const averageMagnitude = readingBufferRef.current.reduce((a, b) => a + b, 0) / readingBufferRef.current.length;

    // 3. Critérios de Validação CORRIGIDOS
    
    // A: O pico atual é maior que a média + o offset?
    const isSignificantPeak = magnitude > (averageMagnitude + STEP_THRESHOLD_OFFSET);

    // B: Tempo mínimo (Ninguém caminha a 10 passos por segundo)
    const timeSinceLastStep = currentTime - lastStepTime.current;
    const isValidTiming = timeSinceLastStep > MIN_TIME_BETWEEN_STEPS;

    // C: Range de segurança CORRIGIDO (O erro estava aqui!)
    // Valores em Gs: Parado = 1.0. Caminhando = 1.1 a 1.8. Correndo > 2.0
    // Antes estava > 8.5 (errado), agora está > 1.1 (certo)
    const isValidRange = magnitude > 1.1 && magnitude < 3.0; 

    const isStep = isSignificantPeak && isValidTiming && isValidRange;

    if (isStep) {
      lastStepTime.current = currentTime;

      // Animação de feedback
      Animated.sequence([
        Animated.timing(stepAnimation, {
          toValue: 1.2,
          duration: 100,
          useNativeDriver: true,
        }),
        Animated.timing(stepAnimation, {
          toValue: 1,
          duration: 100,
          useNativeDriver: true,
        }),
      ]).start();

      return true;
    }
    return false;
  };

  // Lógica de subscrição
  const subscribe = () => {
    if (!hasPermission) return;

    setSubscription(
      Accelerometer.addListener(accelerometerData => {
        try {
          const { x, y, z } = accelerometerData;

          // Verificar se os dados são válidos
          if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') {
            return;
          }

          // Calcular magnitude
          const magnitude = Math.sqrt(x * x + y * y + z * z);

          // Debug: Log dos valores para análise
          console.log(`Magnitude: ${magnitude.toFixed(2)}, Média: ${readingBufferRef.current.length >= READING_BUFFER_SIZE ? (readingBufferRef.current.reduce((a, b) => a + b, 0) / readingBufferRef.current.length).toFixed(2) : 'N/A'}`);

          if (detectStep(magnitude)) {
            setSteps(currentSteps => {
              const newSteps = currentSteps + 1;
              console.log(`Passo detectado! Total: ${newSteps}`);
              return newSteps;
            });
          }
        } catch (error) {
          console.error('Erro no processamento do acelerômetro:', error);
          setError('Erro no processamento dos dados do sensor');
        }
      })
    );
  };

  const unsubscribe = () => {
    if (subscription) {
      subscription.remove();
      setSubscription(null);
    }
  };

  const handleStartStop = async () => {
    // Sempre tentar solicitar permissão quando iniciar
    if (!hasPermission) {
      setIsLoading(true);
      const granted = await requestPermissions();
      setIsLoading(false);
      if (!granted) {
        Alert.alert(
          'Permissão Necessária',
          'Para contar passos, o app precisa acessar o acelerômetro do dispositivo. Vá para Configurações > Apps > StepCounter > Permissões e ative o acesso ao sensor.',
          [{ text: 'OK' }]
        );
        return;
      }
    }

    // Animação do botão
    Animated.sequence([
      Animated.timing(buttonAnimation, {
        toValue: 0.9,
        duration: 50,
        useNativeDriver: true,
      }),
      Animated.timing(buttonAnimation, {
        toValue: 1,
        duration: 50,
        useNativeDriver: true,
      }),
    ]).start();

    if (isCounting) {
      unsubscribe();
      setIsCounting(false);
    } else {
      subscribe();
      setIsCounting(true);
      setError(null);
    }
  };

  // Função para solicitar permissão manualmente
  const handleRequestPermission = async () => {
    setIsLoading(true);
    const granted = await requestPermissions();
    setIsLoading(false);

    if (granted) {
      Alert.alert('Sucesso', 'Permissão concedida! Agora você pode começar a contar passos.');
    } else {
      Alert.alert(
        'Permissão Negada',
        'Sem permissão para acessar o acelerômetro, o contador de passos não funcionará.',
        [{ text: 'OK' }]
      );
    }
  };

  const handleReset = () => {
    Alert.alert(
      'Resetar Contador',
      'Tem certeza que deseja resetar todos os passos?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Resetar',
          style: 'destructive',
          onPress: () => {
            setSteps(0);
            setIsCounting(false);
            unsubscribe();
            readingBufferRef.current = [];
          }
        }
      ]
    );
  };

  if (isLoading) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text style={styles.loadingText}>Carregando StepCounter v2.0...</Text>
      </View>
    );
  }

  // --- Componentes Visuais Melhorados ---
  return (
    <View style={styles.container}>
      {/* Header com título */}
      <View style={styles.header}>
        <MaterialIcons name="directions-walk" size={32} color="#6557E0" />
        <Text style={styles.headerTitle}>StepCounter v2.1</Text>
      </View>

      {/* Status e Erros */}
      {error && (
        <View style={styles.errorBox}>
          <MaterialIcons name="error-outline" size={20} color="#D32F2F" />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* Detecção Automática Ativa Box */}
      <View style={[styles.detectionBox, !hasPermission && styles.detectionBoxDisabled]}>
        <MaterialIcons
          name="smartphone"
          size={24}
          color={hasPermission ? "#38A169" : "#FF9800"}
        />
        <View style={{ marginLeft: 10, flex: 1 }}>
          <Text style={[styles.detectionTitle, !hasPermission && styles.detectionTitleDisabled]}>
            Detecção automática {isCounting ? 'ativa' : 'inativa'}
          </Text>
          <Text style={[styles.detectionText, !hasPermission && styles.detectionTextDisabled]}>
            {hasPermission
              ? "Os passos serão contados usando o acelerômetro do seu celular."
              : "Permissão necessária para detectar passos automaticamente."
            }
          </Text>
        </View>
        {isCounting && (
          <View style={styles.pulseIndicator}>
            <Animated.View style={[styles.pulseDot, { transform: [{ scale: stepAnimation }] }]} />
          </View>
        )}
      </View>

      {/* Total de Passos Card */}
      <Animated.View style={[styles.mainCard, { transform: [{ scale: stepAnimation }] }]}>
        <Text style={styles.cardTitle}>Total de Passos</Text>
        <Text style={styles.stepCount}>{steps.toLocaleString()}</Text>
        {isCounting && (
          <View style={styles.recordingIndicator}>
            <MaterialIcons name="radio-button-checked" size={16} color="#38A169" />
            <Text style={styles.recordingText}>Gravando...</Text>
          </View>
        )}
      </Animated.View>

      {/* Calorias e KM Cards */}
      <View style={styles.metricsContainer}>
        <View style={styles.metricCard}>
          <Text style={styles.metricValueRed}>{calories}</Text>
          <Text style={styles.metricLabel}>Calorias</Text>
          <Text style={styles.metricSubLabel}>Queimadas</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricValueGreen}>{distanceKm}</Text>
          <Text style={styles.metricLabel}>Km</Text>
          <Text style={styles.metricSubLabel}>Percorridos</Text>
        </View>
      </View>

      {/* Botão de Permissão (se necessário) */}
      {!hasPermission && (
        <TouchableOpacity
          style={styles.buttonPermission}
          onPress={handleRequestPermission}
          disabled={isLoading}
        >
          <MaterialIcons name="security" size={24} color="white" />
          <Text style={styles.buttonText}>
            {isLoading ? 'Solicitando...' : 'Permitir Acesso ao Sensor'}
          </Text>
        </TouchableOpacity>
      )}

      {/* Botões */}
      <Animated.View style={{ transform: [{ scale: buttonAnimation }] }}>
        <TouchableOpacity
          style={[styles.buttonPrimary, {
            backgroundColor: isCounting ? '#D32F2F' : '#6557E0',
            opacity: !hasPermission ? 0.6 : 1
          }]}
          onPress={handleStartStop}
          disabled={!hasPermission && !isCounting}
        >
          <MaterialIcons name={isCounting ? "pause" : "play-arrow"} size={28} color="white" />
          <Text style={styles.buttonText}>
            {isCounting ? 'Parar Contagem' : 'Iniciar Contagem'}
          </Text>
        </TouchableOpacity>
      </Animated.View>

      <TouchableOpacity
        style={styles.buttonSecondary}
        onPress={handleReset}
      >
        <MaterialIcons name="refresh" size={24} color="#6557E0" />
        <Text style={[styles.buttonText, { color: '#6557E0' }]}>Resetar Contador</Text>
      </TouchableOpacity>

      {/* Estatísticas adicionais */}
      {steps > 0 && (
        <View style={styles.statsContainer}>
          <Text style={styles.statsTitle}>Estatísticas da Sessão</Text>
          <View style={styles.statsRow}>
            <Text style={styles.statsLabel}>Ritmo médio:</Text>
            <Text style={styles.statsValue}>
              {steps > 0 ? `${(MIN_TIME_BETWEEN_STEPS / 1000).toFixed(1)}s por passo` : '--'}
            </Text>
          </View>
          <View style={styles.statsRow}>
            <Text style={styles.statsLabel}>Tempo estimado:</Text>
            <Text style={styles.statsValue}>
              {steps > 0 ? `${Math.floor(steps * MIN_TIME_BETWEEN_STEPS / 60000)}min ${Math.floor((steps * MIN_TIME_BETWEEN_STEPS / 1000) % 60)}s` : '--'}
            </Text>
          </View>
        </View>
      )}

      <Text style={styles.instructionText}>
        {!hasPermission
          ? "Permita o acesso ao acelerômetro para começar a contar passos"
          : isCounting
            ? "Caminhe naturalmente com o celular no bolso ou na mão"
            : "Clique em 'Iniciar Contagem' para começar"
        }
      </Text>
    </View>
  );
}

// --- Estilização Melhorada (StepCounter v2.0) ---
const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    paddingTop: 60,
    backgroundColor: '#F5F5F9',
  },
  centered: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 18,
    color: '#6557E0',
    fontWeight: 'bold',
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#6557E0',
    marginLeft: 10,
  },

  // Error Box
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFEBEE',
    padding: 12,
    borderRadius: 8,
    marginBottom: 15,
    borderLeftWidth: 4,
    borderLeftColor: '#D32F2F',
  },
  errorText: {
    fontSize: 14,
    color: '#D32F2F',
    marginLeft: 8,
    flex: 1,
  },

  // Detection Box
  detectionBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E6F4EA',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
    borderLeftWidth: 5,
    borderLeftColor: '#38A169',
  },
  detectionBoxDisabled: {
    backgroundColor: '#FFF3E0',
    borderLeftColor: '#FF9800',
  },
  detectionTitle: {
    fontWeight: 'bold',
    color: '#38A169',
  },
  detectionTitleDisabled: {
    color: '#FF9800',
  },
  detectionText: {
    fontSize: 12,
    color: '#38A169',
  },
  detectionTextDisabled: {
    color: '#FF9800',
  },
  pulseIndicator: {
    marginLeft: 10,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#38A169',
  },

  // Main Card
  mainCard: {
    backgroundColor: 'white',
    padding: 30,
    borderRadius: 15,
    alignItems: 'center',
    marginBottom: 20,
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
  },
  cardTitle: {
    fontSize: 18,
    color: '#555',
    marginBottom: 10,
  },
  stepCount: {
    fontSize: 70,
    fontWeight: 'bold',
    color: '#6557E0',
    marginBottom: 5,
  },
  recordingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E6F4EA',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  recordingText: {
    fontSize: 12,
    color: '#38A169',
    marginLeft: 4,
    fontWeight: 'bold',
  },

  // Metrics Container
  metricsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 30,
  },
  metricCard: {
    backgroundColor: 'white',
    width: '48%',
    padding: 20,
    borderRadius: 15,
    alignItems: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
  },
  metricValueRed: {
    fontSize: 30,
    fontWeight: 'bold',
    color: '#D32F2F',
  },
  metricValueGreen: {
    fontSize: 30,
    fontWeight: 'bold',
    color: '#38A169',
  },
  metricLabel: {
    fontSize: 14,
    color: '#555',
    marginTop: 5,
  },
  metricSubLabel: {
    fontSize: 10,
    color: '#888',
    marginTop: 2,
  },

  // Buttons
  buttonPrimary: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 15,
    borderRadius: 10,
    marginBottom: 15,
  },
  buttonPermission: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 15,
    borderRadius: 10,
    backgroundColor: '#FF9800', // Laranja para chamar atenção
    marginBottom: 15,
  },
  buttonSecondary: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 15,
    borderRadius: 10,
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#6557E0',
    marginBottom: 20,
  },
  buttonText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: 'white',
    marginLeft: 10,
  },

  // Stats Container
  statsContainer: {
    backgroundColor: 'white',
    padding: 20,
    borderRadius: 15,
    marginBottom: 20,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
  },
  statsTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 15,
    textAlign: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  statsLabel: {
    fontSize: 14,
    color: '#666',
  },
  statsValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#333',
  },

  // Instruction Text
  instructionText: {
    textAlign: 'center',
    fontSize: 14,
    color: '#888',
    marginTop: 10,
    lineHeight: 20,
  },
});
