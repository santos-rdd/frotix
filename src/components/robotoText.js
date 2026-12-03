import React, { useContext } from 'react';
import {
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
} from 'react-native';

const FONTES_ROBOTO = {
  '300': 'Roboto_300Light',
  '400': 'Roboto_400Regular',
  '500': 'Roboto_500Medium',
  '600': 'Roboto_600SemiBold',
  '700': 'Roboto_700Bold',
  '800': 'Roboto_800ExtraBold',
  '900': 'Roboto_900Black',
};

const ContextoPesoFonte = React.createContext('400');

function normalizarPeso(peso, pesoHerdado = '400') {
  const normalizado = peso === 'bold' ? '700' : peso === 'normal' ? '400' : String(peso || pesoHerdado);
  return FONTES_ROBOTO[normalizado] ? normalizado : pesoHerdado;
}

const RobotoText = React.forwardRef(function RobotoText({ style, ...props }, ref) {
  const pesoHerdado = useContext(ContextoPesoFonte);
  const peso = normalizarPeso(StyleSheet.flatten(style)?.fontWeight, pesoHerdado);

  return (
    <ContextoPesoFonte.Provider value={peso}>
      <NativeText
        {...props}
        ref={ref}
        style={[style, { fontFamily: FONTES_ROBOTO[peso] }]}
      />
    </ContextoPesoFonte.Provider>
  );
});

export const RobotoTextInput = React.forwardRef(function RobotoTextInput({ style, ...props }, ref) {
  const peso = normalizarPeso(StyleSheet.flatten(style)?.fontWeight);

  return (
    <NativeTextInput
      {...props}
      ref={ref}
      style={[style, { fontFamily: FONTES_ROBOTO[peso] }]}
    />
  );
});

export default RobotoText;
