/**
 * ⚡ FUNNEL RADAR & SCROLL ANALYTICS TRACKER (v3.0 - Zero-Duplicate & Reliable Delivery)
 * Rastreamento preciso etapa a etapa sem duplicar requisições por evento.
 */
(function () {
  'use strict';

  var ENDPOINT = 'https://funnel-checkout-27-whats-psi.vercel.app/api/funnel-analytics';

  // 1. Session ID estável (mesmo navegador mantém mesmo ID)
  var sidKey = 'funnel_analytics_sid';
  var sessionId = '';
  try {
    sessionId = sessionStorage.getItem(sidKey) || localStorage.getItem(sidKey) || '';
    if (!sessionId) {
      sessionId = 's_' + Math.random().toString(36).substring(2, 9) + '_' + Date.now().toString(36);
      sessionStorage.setItem(sidKey, sessionId);
      localStorage.setItem(sidKey, sessionId);
    }
  } catch (e) {
    sessionId = 's_' + Math.random().toString(36).substring(2, 10);
  }

  // 2. Extração e persistência de UTMs
  var urlParams = new URLSearchParams(window.location.search);
  var utm = {
    utm_source: urlParams.get('utm_source') || '',
    utm_campaign: urlParams.get('utm_campaign') || '',
    utm_medium: urlParams.get('utm_medium') || '',
    utm_content: urlParams.get('utm_content') || '',
  };
  try {
    if (utm.utm_source || utm.utm_campaign) {
      sessionStorage.setItem('utm_source', utm.utm_source);
      sessionStorage.setItem('utm_campaign', utm.utm_campaign);
      sessionStorage.setItem('utm_medium', utm.utm_medium);
      sessionStorage.setItem('utm_content', utm.utm_content);
    } else {
      utm.utm_source = sessionStorage.getItem('utm_source') || '';
      utm.utm_campaign = sessionStorage.getItem('utm_campaign') || '';
      utm.utm_medium = sessionStorage.getItem('utm_medium') || '';
      utm.utm_content = sessionStorage.getItem('utm_content') || '';
    }
  } catch (e) {}

  var firedEvents = {};
  try {
    var savedEvents = sessionStorage.getItem('funnel_fired_events');
    if (savedEvents) firedEvents = JSON.parse(savedEvents) || {};
  } catch (e) {}

  function markFired(event) {
    firedEvents[event] = true;
    try {
      sessionStorage.setItem('funnel_fired_events', JSON.stringify(firedEvents));
    } catch (e) {}
  }

  function sendPixelGet(event, step, scrollVal, vslVal) {
    try {
      var img = new Image();
      var qs =
        'sid=' + encodeURIComponent(sessionId) +
        '&event=' + encodeURIComponent(event) +
        '&step=' + encodeURIComponent(step || event) +
        '&scroll=' + encodeURIComponent(scrollVal) +
        '&vsl=' + encodeURIComponent(vslVal) +
        '&t=' + Date.now();
      if (utm.utm_source) qs += '&utm_source=' + encodeURIComponent(utm.utm_source);
      if (utm.utm_campaign) qs += '&utm_campaign=' + encodeURIComponent(utm.utm_campaign);
      if (utm.utm_medium) qs += '&utm_medium=' + encodeURIComponent(utm.utm_medium);
      if (utm.utm_content) qs += '&utm_content=' + encodeURIComponent(utm.utm_content);
      img.src = ENDPOINT + '?' + qs;
      return true;
    } catch (e) {
      return false;
    }
  }

  function sendBeaconPost(event, step, scrollVal, vslVal, extra) {
    var payload = {
      sessionId: sessionId,
      event: event,
      step: step || event,
      utm: utm,
      scrollPercent: scrollVal,
      vslSeconds: vslVal,
      extra: extra,
    };
    var jsonStr = JSON.stringify(payload);

    try {
      if (navigator.sendBeacon) {
        var blob = new Blob([jsonStr], { type: 'text/plain' });
        if (navigator.sendBeacon(ENDPOINT, blob)) {
          return true;
        }
      }
      if (window.fetch) {
        fetch(ENDPOINT, {
          method: 'POST',
          mode: 'cors',
          headers: { 'Content-Type': 'text/plain' },
          body: jsonStr,
          keepalive: true,
        }).catch(function () {});
        return true;
      }
    } catch (e) {}
    return false;
  }

  function sendEvent(event, step, extra) {
    if (!extra) extra = {};
    if (firedEvents[event] && !extra.allowRepeat) return;
    markFired(event);

    var scrollVal = extra.scrollPercent || 0;
    var vslVal = extra.vslSeconds || 0;

    // 1 requisição limpa por evento:
    // - Eventos de clique/navegação usam sendBeacon (sobrevive ao sair da página) com fallback para Pixel GET
    // - Eventos passivos usam Pixel GET (100% imune a CORS/WebView)
    if (extra.beaconFirst) {
      if (!sendBeaconPost(event, step, scrollVal, vslVal, extra)) {
        sendPixelGet(event, step, scrollVal, vslVal);
      }
    } else {
      sendPixelGet(event, step, scrollVal, vslVal);
    }
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.hasAttribute('hidden')) return false;
    if (el.style && el.style.display === 'none') return false;
    if (window.getComputedStyle) {
      var st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
    }
    return true;
  }

  // ═════════════════════════════════════════════════════════════════════
  // DETECÇÃO AUTOMÁTICA DA ETAPA
  // ═════════════════════════════════════════════════════════════════════

  function init() {
    var href = (window.location.href || '').toLowerCase();
    var path = (window.location.pathname || '').toLowerCase();

    var isResultado =
      path.indexOf('resultado') !== -1 ||
      href.indexOf('resultado') !== -1 ||
      !!document.getElementById('countdown') ||
      !!document.getElementById('display-phone');

    var isThankYouOrUpsell =
      path.indexOf('thank-you') !== -1 ||
      path.indexOf('/up1') !== -1 ||
      path.indexOf('/up2') !== -1 ||
      path.indexOf('/sistema') !== -1;

    var isCheckout =
      !isResultado &&
      !isThankYouOrUpsell &&
      (path.indexOf('checkout') !== -1 || !!document.getElementById('payment-element'));

    var isEtapa1 =
      !isResultado &&
      !isThankYouOrUpsell &&
      !isCheckout &&
      (!!document.getElementById('phone-form') ||
        !!document.getElementById('vista-numero') ||
        !!document.getElementById('submit-btn') ||
        path.indexOf('/2') !== -1 ||
        path.indexOf('/lat') !== -1);

    // ──────────────────────────── ETAPA 1 (FORM + VSL) ────────────────────────────
    if (isEtapa1) {
      sendEvent('form_view', 'etapa_1_formulario');

      var submitBtn = document.getElementById('submit-btn');
      var phoneForm = document.getElementById('phone-form');
      var vistaAnalise = document.getElementById('vista-analise');
      var vslStartTime = 0;
      var vslInterval = null;

      function startVslTracking() {
        if (vslStartTime) return;
        vslStartTime = Date.now();
        sendEvent('vsl_start', 'etapa_2_vsl_iniciada');

        vslInterval = setInterval(function () {
          var elapsedSec = Math.floor((Date.now() - vslStartTime) / 1000);
          if (elapsedSec >= 30) sendEvent('vsl_30s', 'vsl_30s', { vslSeconds: elapsedSec });
          if (elapsedSec >= 60) sendEvent('vsl_1m', 'vsl_1m', { vslSeconds: elapsedSec });
          if (elapsedSec >= 120) sendEvent('vsl_2m', 'vsl_2m', { vslSeconds: elapsedSec });
          if (elapsedSec >= 180) sendEvent('vsl_3m', 'vsl_3m', { vslSeconds: elapsedSec });
          if (elapsedSec >= 300) sendEvent('vsl_5m', 'vsl_5m', { vslSeconds: elapsedSec });
          if (elapsedSec >= 465) sendEvent('vsl_7m45s', 'vsl_7m45s', { vslSeconds: elapsedSec });
        }, 5000);
      }

      function onPhoneSubmit() {
        sendEvent('form_submit', 'etapa_1_numero_enviado', { beaconFirst: true });
        // Checa em seguida se a VSL abriu mesmo que o observer atrase
        setTimeout(function () {
          if (vistaAnalise && isElementVisible(vistaAnalise)) {
            startVslTracking();
          }
        }, 600);
      }

      if (submitBtn) submitBtn.addEventListener('click', onPhoneSubmit);
      if (phoneForm) phoneForm.addEventListener('submit', onPhoneSubmit);

      if (vistaAnalise) {
        if (isElementVisible(vistaAnalise)) {
          startVslTracking();
        } else {
          if (window.MutationObserver) {
            var observer = new MutationObserver(function () {
              if (isElementVisible(vistaAnalise)) {
                startVslTracking();
                observer.disconnect();
              }
            });
            observer.observe(vistaAnalise, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
          }
          // Fallback seguro por polling caso algum script mude classe sem disparar no hidden
          var vslCheckIv = setInterval(function () {
            if (isElementVisible(vistaAnalise)) {
              startVslTracking();
              clearInterval(vslCheckIv);
            }
          }, 1500);
        }
      }

      // Observar botão de CTA da VSL quando liberado
      var ctaSlot =
        document.querySelector('[data-cta-slot]') ||
        document.querySelector('.cta-slot') ||
        document.getElementById('cta-btn-vsl');
      var ctaLink = document.querySelector('[data-cta-result]');

      function onVslCtaClick() {
        sendEvent('vsl_cta_clicked', 'vsl_cta_clicado', { beaconFirst: true });
      }

      if (ctaSlot) {
        if (isElementVisible(ctaSlot)) {
          sendEvent('vsl_cta_revealed', 'vsl_cta_liberado');
        } else if (window.MutationObserver) {
          var ctaObserver = new MutationObserver(function () {
            if (isElementVisible(ctaSlot)) {
              sendEvent('vsl_cta_revealed', 'vsl_cta_liberado');
              ctaObserver.disconnect();
            }
          });
          ctaObserver.observe(ctaSlot, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
        }
        ctaSlot.addEventListener('click', onVslCtaClick);
      }
      if (ctaLink && ctaLink !== ctaSlot) {
        ctaLink.addEventListener('click', onVslCtaClick);
      }
    }

    // ──────────────────────────── ETAPA 2 (RESULTADO) ────────────────────────────
    if (isResultado) {
      sendEvent('resultado_view', 'etapa_3_resultado_aberto');

      var maxScroll = 0;
      var scrollTimer = null;
      var btns = document.querySelectorAll('#checkout-btn, .checkout-btn, a.checkout-link');

      function checkButtonVisibility() {
        if (firedEvents['btn_in_view']) return;
        for (var i = 0; i < btns.length; i++) {
          var rect = btns[i].getBoundingClientRect();
          if (rect.top < window.innerHeight && rect.bottom >= 0) {
            sendEvent('btn_in_view', 'resultado_botao_visivel_na_tela');
            break;
          }
        }
      }

      function checkScroll() {
        var h = document.documentElement;
        var b = document.body;
        var scrollHeight = Math.max(h.scrollHeight || 0, b.scrollHeight || 0);
        var clientHeight = h.clientHeight || window.innerHeight || 1;
        var currentScroll = h.scrollTop || b.scrollTop || window.pageYOffset || 0;

        var totalDist = scrollHeight - clientHeight;
        var percent = totalDist > 0 ? Math.round((currentScroll / totalDist) * 100) : 0;
        if (isNaN(percent) || percent < 0) percent = 0;
        if (percent > 100) percent = 100;

        if (percent > maxScroll) {
          maxScroll = percent;
          if (maxScroll >= 25) sendEvent('scroll_25', 'resultado_scroll_25', { scrollPercent: maxScroll });
          if (maxScroll >= 50) sendEvent('scroll_50', 'resultado_scroll_50', { scrollPercent: maxScroll });
          if (maxScroll >= 75) sendEvent('scroll_75', 'resultado_scroll_75', { scrollPercent: maxScroll });
          if (maxScroll >= 90) sendEvent('scroll_100', 'resultado_scroll_100', { scrollPercent: maxScroll });
        }

        checkButtonVisibility();
      }

      window.addEventListener(
        'scroll',
        function () {
          if (!scrollTimer) {
            scrollTimer = setTimeout(function () {
              checkScroll();
              scrollTimer = null;
            }, 250);
          }
        },
        { passive: true }
      );

      if ('IntersectionObserver' in window && btns.length > 0) {
        var btnObserver = new IntersectionObserver(
          function (entries) {
            for (var i = 0; i < entries.length; i++) {
              if (entries[i].isIntersecting) {
                sendEvent('btn_in_view', 'resultado_botao_visivel_na_tela');
                btnObserver.disconnect();
                break;
              }
            }
          },
          { threshold: 0.1 }
        );

        for (var j = 0; j < btns.length; j++) {
          btnObserver.observe(btns[j]);
        }
      }

      for (var k = 0; k < btns.length; k++) {
        btns[k].addEventListener('click', function () {
          sendEvent('btn_clicked', 'resultado_botao_clicado', { beaconFirst: true });
        });
      }

      setTimeout(checkScroll, 1000);
    }

    // ──────────────────────────── CHECKOUT & COMPRA ────────────────────────────
    if (isCheckout) {
      if (document.getElementById('payment-element') || document.querySelector('form')) {
        sendEvent('checkout_view', 'checkout_aberto');
      }
    }

    if (isThankYouOrUpsell) {
      sendEvent('checkout_success', 'compra_confirmada', { beaconFirst: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
