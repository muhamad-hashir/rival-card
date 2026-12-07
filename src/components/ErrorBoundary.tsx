// src/components/ErrorBoundary.tsx - Playful Global Error Boundary for Rival Card
import React, { Component, ErrorInfo, ReactNode } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  SafeAreaView,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StatIcon } from './ui/StatIcon';

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: (error: Error, resetError: () => void) => ReactNode;
  onReset?: () => void;
}

export interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.setState({ errorInfo });
    console.error('[RivalCard ErrorBoundary] Uncaught runtime exception caught:', error, errorInfo);
  }

  handleRestart = (): void => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
    });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback && this.state.error) {
        return this.props.fallback(this.state.error, this.handleRestart);
      }

      return (
        <SafeAreaView style={styles.safeArea}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            bounces={false}
          >
            <View style={styles.card}>
              {/* Playful Icon */}
              <View style={styles.iconCircle}>
                <StatIcon name="cards" size={32} framed={false} />
              </View>

              {/* Title */}
              <Text style={styles.title}>OOPS! SOMETHING WENT WRONG</Text>

              {/* Subtitle */}
              <Text style={styles.subtitle}>
                The cards got a little tangled up. Don&apos;t worry, your progress and inventory are safe!
              </Text>

              {/* Collapsed/Formatted Error Message */}
              {this.state.error?.message ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText} numberOfLines={3}>
                    {this.state.error.message}
                  </Text>
                </View>
              ) : null}

              {/* Restart Button */}
              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.restartButton, { flexDirection: 'row', gap: 8 }]}
                onPress={this.handleRestart}
              >
                <Text style={styles.restartButtonText}>Tap to Restart</Text>
                <Ionicons name="refresh" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </ScrollView>
        </SafeAreaView>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFF8E7',
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFDF7',
    borderRadius: 24,
    borderWidth: 3,
    borderColor: '#2D1F17',
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: 'center',
    shadowColor: '#2D1F17',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 8,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#FEF3C7',
    borderWidth: 3,
    borderColor: '#2D1F17',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  iconEmoji: {
    fontSize: 36,
  },
  title: {
    fontFamily: Platform.select({
      web: '"Fredoka_700Bold", "Fredoka", system-ui, -apple-system, sans-serif',
      default: 'Fredoka_700Bold',
    }),
    fontWeight: '800',
    fontSize: 22,
    color: '#2D1F17',
    textAlign: 'center',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  subtitle: {
    fontFamily: Platform.select({
      web: '"Fredoka_500Medium", "Fredoka", system-ui, -apple-system, sans-serif',
      default: 'Fredoka_500Medium',
    }),
    fontWeight: '500',
    fontSize: 14,
    color: '#78350F',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
    paddingHorizontal: 8,
  },
  errorBox: {
    width: '100%',
    backgroundColor: '#FFF1F2',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#FECDD3',
    padding: 12,
    marginBottom: 24,
  },
  errorText: {
    fontFamily: Platform.select({
      web: 'monospace, system-ui',
      default: 'monospace',
    }),
    fontSize: 12,
    color: '#DC2626',
    textAlign: 'center',
  },
  restartButton: {
    width: '100%',
    backgroundColor: '#10B981', // Modern vibrant emerald green
    borderBottomWidth: 4,
    borderColor: '#059669',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 4,
  },
  restartButtonText: {
    fontFamily: Platform.select({
      web: '"Fredoka_700Bold", "Fredoka", system-ui, -apple-system, sans-serif',
      default: 'Fredoka_700Bold',
    }),
    fontWeight: '800',
    fontSize: 16,
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
});
