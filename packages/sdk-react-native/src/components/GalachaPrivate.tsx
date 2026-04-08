/**
 * GalachaPrivate - Wrap sensitive views to mask them in screen capture
 *
 * Usage:
 *   <GalachaPrivate>
 *     <CreditCardForm />
 *   </GalachaPrivate>
 */

import React, { useEffect, useRef } from 'react';
import { View, findNodeHandle } from 'react-native';
import { setMaskViewTags } from '../recorder/screen';

const activeTags = new Set<number>();

function updateNativeMask() {
  setMaskViewTags(Array.from(activeTags));
}

export function GalachaPrivate({ children, style }: { children: React.ReactNode; style?: object }) {
  const viewRef = useRef<InstanceType<typeof View>>(null);

  useEffect(() => {
    const node = viewRef.current;
    if (!node) return;

    const tag = findNodeHandle(node);
    if (tag == null) return;

    activeTags.add(tag);
    updateNativeMask();

    return () => {
      activeTags.delete(tag);
      updateNativeMask();
    };
  }, []);

  return (
    <View ref={viewRef} style={style} collapsable={false}>
      {children}
    </View>
  );
}
