import Text from '../robotoText.js';
import React, { useCallback, useRef, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { apiFetch, obterUsuarioLogado } from '../../services/api.js';
import { assinarSincronizacaoFinanceira } from '../../services/financialSyncEvents.js';
import {
  combinarAtividadesRecentes,
  listarTransacoesFinanceirasLocais,
  obterAtividadesFinanceirasConfirmadas,
  salvarAtividadesFinanceirasConfirmadas,
} from '../../services/financialOfflineViewService.js';

export default function RecentActivity({ limite = 4, onMenuPress }) {
  const [atividades, setAtividades] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const montado = useRef(true);
  const buscando = useRef(false); 
  const novaConsultaSolicitada = useRef(false);

  const carregar = useCallback(async () => {
    if (buscando.current) {
      novaConsultaSolicitada.current = true;
      return;
    }
    buscando.current = true;
    setCarregando(true);

    let usuarioId = null;
    try {
      const usuario = await obterUsuarioLogado();
      usuarioId = usuario?.id || usuario?.sub || null;
    } catch (e) {
      console.error('Erro ao identificar usuário das atividades financeiras:', e);
    }

    if (usuarioId) {
      try {
        const [atividadesLocaisConfirmadas, transacoesLocais] = await Promise.all([
          obterAtividadesFinanceirasConfirmadas(usuarioId),
          listarTransacoesFinanceirasLocais(usuarioId),
        ]);
        if (montado.current) {
          setAtividades(combinarAtividadesRecentes(atividadesLocaisConfirmadas, transacoesLocais, limite));
        }
      } catch (e) {
        console.error('Erro ao carregar atividades financeiras locais:', e);
      }
    }

    try {
      const r = await apiFetch(
        `/resumo/atividades-recentes?limite=${limite}&t=${Date.now()}`,
        { headers: { 'Cache-Control': 'no-cache' } }
      );
      if (!r.ok) throw new Error(`Erro na requisição: ${r.status}`);
      const json = await r.json();
      if (!json?.sucesso || !Array.isArray(json.atividades)) {
        throw new Error(json?.mensagem || 'Resposta inválida de atividades recentes.');
      }
      if (usuarioId) await salvarAtividadesFinanceirasConfirmadas(usuarioId, json.atividades);
      const transacoesLocais = usuarioId
        ? await listarTransacoesFinanceirasLocais(usuarioId)
        : [];
      if (montado.current) {
        setAtividades(combinarAtividadesRecentes(json.atividades, transacoesLocais, limite));
      }
    } catch (e) {
      console.error('Erro ao buscar atividades:', e);
    } finally {
      buscando.current = false;
      if (montado.current) setCarregando(false);
      if (montado.current && novaConsultaSolicitada.current) {
        novaConsultaSolicitada.current = false;
        void carregar();
      }
    }
  }, [limite]);

  useFocusEffect(
    useCallback(() => {
      montado.current = true;
      void carregar();
      const cancelarInscricao = assinarSincronizacaoFinanceira(carregar);
      return () => {
        montado.current = false;
        cancelarInscricao();
      };
    }, [carregar])
  );

  return (
    <View style={styles.sectionContainer}>
      <View style={styles.activityHeaderRow}>
        <Text style={styles.sectionTitle}>Atividade Recente</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={carregar}
            disabled={carregando}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Atualizar atividades"
          >
            {carregando ? (
              <ActivityIndicator size="small" color="#FFF" />
            ) : (
              <Feather name="rotate-cw" size={18} color="#FFF" />
            )}
          </TouchableOpacity>
          {onMenuPress && (
            <TouchableOpacity onPress={onMenuPress} hitSlop={10}>
              <Feather name="more-horizontal" size={20} color="#FFF" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {atividades.length === 0 && !carregando && (
        <Text style={styles.activityDate}>Nenhuma atividade recente.</Text>
      )}

      {atividades.map((item) => (
        <View key={item.id} style={styles.activityCard}>

         <View style={styles.activityLeft}>
            <View style={styles.activityIconBox}>
              <Feather
                name={item.tipo === 'entrada' ? 'arrow-up' : 'arrow-down'}
                size={16}
                color={item.tipo === 'entrada' ? '#2541ff' : '#b22222'}
              />
            </View>

            <View style={styles.activityTextContainer}>
              <Text
                style={styles.activityTitle}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {item.titulo}
              </Text>

              <Text style={styles.activityDate}>{item.data}</Text>
            </View>
          </View>

          <View style={styles.activityRight}>
            <Text style={[styles.activityValueText, { color: item.tipo === 'entrada' ? '#2541ff' : 'black' }]}>
              {item.valor}
            </Text>
            <Text style={styles.activitySaldoApos}>{item.saldoApos}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionContainer: {
    paddingHorizontal: 30,
    marginLeft: 20,
    marginTop: 20,
    width: '100%', 
  },
  sectionTitle: {
    color: '#FFF',
    fontSize: 18,
    marginBottom: 15,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  activityHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  activityCard: {
    backgroundColor: '#CBD0DC',
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    borderRadius: 16,
  },
  activityLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  activityTextContainer: {
    flex: 1,
    minWidth: 0,
  },
  activityIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent'
  },
  activityTitle: {
    color: 'black',
    fontSize: 14,
    fontWeight: '500',
  },
  activityDate: {
    color: '#888',
    fontSize: 11,
    marginTop: 2,
  },
  activityRight: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  activityValueText: {
    fontSize: 14,
    fontWeight: '600',
  },
  activitySaldoApos: {
    color: '#888',
    fontSize: 10,
    marginTop: 2,
  },
});