/**
 * React Native type declarations for the SDK
 * These are minimal type definitions to allow TypeScript compilation
 * without requiring full react-native as a dev dependency.
 * Users will have react-native installed as a peer dependency.
 */

declare module 'react-native' {
  import type { ReactNode, ComponentType } from 'react';

  export type AppStateStatus = 'active' | 'background' | 'inactive' | 'unknown' | 'extension';

  export const AppState: {
    currentState: AppStateStatus;
    addEventListener(
      type: 'change',
      listener: (state: AppStateStatus) => void
    ): { remove: () => void };
  };

  export const Platform: {
    OS: 'ios' | 'android' | 'web' | 'windows' | 'macos';
    Version: string | number;
    constants?: {
      systemName?: string;
      Model?: string;
    };
  };

  export const Dimensions: {
    get(dim: 'window' | 'screen'): {
      width: number;
      height: number;
      scale: number;
      fontScale: number;
    };
  };

  export const NativeModules: {
    SettingsManager?: {
      settings?: {
        AppleLocale?: string;
        AppleLanguages?: string[];
      };
    };
    I18nManager?: {
      localeIdentifier?: string;
    };
  };

  export interface GestureResponderEvent {
    nativeEvent: {
      pageX: number;
      pageY: number;
      locationX: number;
      locationY: number;
      target: number;
      timestamp: number;
      touches: unknown[];
      changedTouches: unknown[];
    };
  }

  export interface PanResponderGestureState {
    dx: number;
    dy: number;
    vx: number;
    vy: number;
    moveX: number;
    moveY: number;
    x0: number;
    y0: number;
    numberActiveTouches: number;
    stateID: number;
  }

  export interface PanResponderCallbacks {
    onStartShouldSetPanResponder?: () => boolean;
    onMoveShouldSetPanResponder?: () => boolean;
    onPanResponderTerminationRequest?: () => boolean;
    onPanResponderGrant?: (e: GestureResponderEvent, gestureState: PanResponderGestureState) => void;
    onPanResponderMove?: (e: GestureResponderEvent, gestureState: PanResponderGestureState) => void;
    onPanResponderRelease?: (e: GestureResponderEvent, gestureState: PanResponderGestureState) => void;
    onPanResponderTerminate?: (e: GestureResponderEvent, gestureState: PanResponderGestureState) => void;
  }

  export interface PanResponderInstance {
    panHandlers: {
      onStartShouldSetResponder?: () => boolean;
      onMoveShouldSetResponder?: () => boolean;
      onResponderGrant?: (e: GestureResponderEvent) => void;
      onResponderMove?: (e: GestureResponderEvent) => void;
      onResponderRelease?: (e: GestureResponderEvent) => void;
      onResponderTerminate?: (e: GestureResponderEvent) => void;
      onResponderTerminationRequest?: () => boolean;
    };
  }

  export const PanResponder: {
    create(config: PanResponderCallbacks): PanResponderInstance;
  };

  export interface ViewStyle {
    flex?: number;
    flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
    justifyContent?: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around' | 'space-evenly';
    alignItems?: 'flex-start' | 'flex-end' | 'center' | 'stretch' | 'baseline';
    width?: number | string;
    height?: number | string;
    backgroundColor?: string;
    [key: string]: unknown;
  }

  export interface ViewProps {
    style?: ViewStyle | ViewStyle[];
    children?: ReactNode;
    onTouchStart?: (e: GestureResponderEvent) => void;
    onTouchMove?: (e: GestureResponderEvent) => void;
    onTouchEnd?: (e: GestureResponderEvent) => void;
    [key: string]: unknown;
  }

  export const View: ComponentType<ViewProps>;

  export const StyleSheet: {
    create<T extends { [key: string]: ViewStyle }>(styles: T): T;
  };
}

declare module '@react-native-async-storage/async-storage' {
  const AsyncStorage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
    clear(): Promise<void>;
  };
  export default AsyncStorage;
}

export {};
