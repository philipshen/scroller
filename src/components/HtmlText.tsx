import { memo, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { parseHnHtml, type Span } from '../lib/html';
import { linkifySpans } from '../lib/linkify';
import { openLink } from '../lib/openLink';
import { gripped } from '../lib/tapHold';
import { MONO, FONT } from '../theme';

type Props = { html: string; color: string; linkColor: string; quoteColor: string; fontSize?: number; /** false: links are plain text */ links?: boolean };

function Spans({ spans, linkColor, links }: { spans: Span[]; linkColor: string; links: boolean }) {
  return (
    <>
      {linkifySpans(spans).map((sp, i) => (
        <Text
          key={i}
          style={[
            sp.italic && { fontStyle: 'italic' },
            sp.bold && { fontWeight: '700' },
            sp.code && { fontFamily: MONO, fontSize: 13 },
            sp.href ? { color: linkColor, textDecorationLine: 'underline' } : null,
          ]}
          onPress={sp.href && links ? () => !gripped() && openLink(sp.href!) : undefined}
        >
          {sp.text}
        </Text>
      ))}
    </>
  );
}

export const HtmlText = memo(function HtmlText({ html, color, linkColor, quoteColor, fontSize = 15, links = true }: Props) {
  const blocks = useMemo(() => parseHnHtml(html), [html]);
  const base = { fontFamily: FONT, color, fontSize, lineHeight: Math.round(fontSize * 1.5) };
  return (
    <View style={{ gap: 8 }}>
      {blocks.map((b, i) => {
        if (b.kind === 'pre')
          return (
            <ScrollView key={i} horizontal style={s.pre} contentContainerStyle={{ padding: 10 }}>
              <Text style={[s.preText, { color }]}>{b.text}</Text>
            </ScrollView>
          );
        return (
          <Text
            key={i}
            style={[base, b.kind === 'quote' && { color: quoteColor, borderLeftWidth: 3, borderLeftColor: quoteColor, paddingLeft: 8 }]}
          >
            <Spans spans={b.spans} linkColor={linkColor} links={links} />
          </Text>
        );
      })}
    </View>
  );
});

const s = StyleSheet.create({
  pre: { backgroundColor: 'rgba(127,127,127,0.12)', borderRadius: 6 },
  preText: { fontFamily: MONO, fontSize: 12.5, lineHeight: 18 },
});
