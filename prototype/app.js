'use strict';

const menuToggle = document.getElementById('menu-toggle');
const mainNav = document.getElementById('main-nav');
document.documentElement.classList.add('js-ready');

function closeMenu() {
  mainNav.classList.remove('is-open');
  menuToggle.setAttribute('aria-expanded', 'false');
}

menuToggle.addEventListener('click', () => {
  const open = mainNav.classList.toggle('is-open');
  menuToggle.setAttribute('aria-expanded', String(open));
});

mainNav.addEventListener('click', event => {
  if (event.target.closest('a')) closeMenu();
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && mainNav.classList.contains('is-open')) {
    closeMenu();
    menuToggle.focus();
  }
});

const desktopNavigation = window.matchMedia('(min-width: 901px)');
desktopNavigation.addEventListener('change', closeMenu);

// Короткое касание сохраняет заполнение до завершения перехода цвета.
document.querySelectorAll('.button, .text-link, .gateway-link, .footer-link').forEach(control => {
  let releaseTimer;

  control.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' || control.disabled) return;
    window.clearTimeout(releaseTimer);
    control.classList.add('is-hug-pressed');
  });

  control.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') return;
    releaseTimer = window.setTimeout(() => control.classList.remove('is-hug-pressed'), 280);
  });

  control.addEventListener('pointercancel', () => {
    window.clearTimeout(releaseTimer);
    control.classList.remove('is-hug-pressed');
  });
});

// Встроенное расписание Sport Priority.
const mount = document.getElementById('widget-mount');
const status = document.getElementById('widget-status');
const retry = document.getElementById('widget-retry');

function showWidget() {
  if (!mount.querySelector('iframe')) return false;
  mount.hidden = false;
  mount.setAttribute('aria-busy', 'false');
  status.hidden = true;
  retry.hidden = true;
  return true;
}

const observer = new MutationObserver(() => {
  if (showWidget()) observer.disconnect();
});
observer.observe(mount, { childList: true, subtree: true });

if (showWidget()) observer.disconnect();

window.setTimeout(() => {
  if (showWidget()) return;
  mount.hidden = true;
  mount.setAttribute('aria-busy', 'false');
  status.textContent = 'Расписание пока не загрузилось. Попробуйте ещё раз чуть позже.';
  retry.hidden = false;
}, 20000);

retry.addEventListener('click', () => window.location.reload());

// Движение внутри рамок сохраняет читаемость и не меняет геометрию страницы.
if (window.anime) {
  const { animate, createTimeline, createScope, createAnimatable, onScroll, stagger } = window.anime;

  createScope({
    mediaQueries: {
      reducedMotion: '(prefers-reduced-motion: reduce)',
      finePointer: '(hover: hover) and (pointer: fine)'
    }
  }).add(scope => {
    if (scope.matches.reducedMotion) return;

    const events = new AbortController();
    const listenerOptions = { signal: events.signal };
    const hero = document.querySelector('.hero');
    const heroFrame = document.querySelector('.hero-art-frame');

    const intro = createTimeline({ defaults: { ease: 'outQuart' }, autoplay: false });
    intro
      .add('.hero-wordmark span', {
        opacity: [0, 1], translateY: [16, 0], duration: 740, delay: stagger(105)
      }, 0)
      .add('.hero-art-image', {
        opacity: [0, 1], scale: [0.78, 1], rotate: [-14, 0], duration: 1250, ease: 'outExpo'
      }, 80)
      .add('.hero-script', {
        opacity: [0, 1], translateX: [-14, 0], duration: 750
      }, 280)
      .add('.hero-message h1, .hero-message p, .hero-actions, .hero-credit', {
        opacity: [0, 1], translateY: [9, 0], duration: 580, delay: stagger(90)
      }, 420);
    intro.play();

    // Во время прокрутки кольцо немного меняет масштаб, оставаясь в своей колонке.
    animate(heroFrame, {
      scale: [1, 0.92],
      ease: 'linear',
      autoplay: onScroll({
        target: hero, enter: 'start start', leave: 'start end', sync: 0.55
      })
    });

    // Цветок вращается в обе стороны вслед за прокруткой.
    document.querySelectorAll('.gateway-flower, .eroflex-art img').forEach(flower => {
      animate(flower, {
        rotate: [-22, 18], scale: [0.84, 0.96], ease: 'linear',
        autoplay: onScroll({ target: flower.parentElement, sync: 0.6 })
      });
    });

    // Раскрытие изображений и текста срабатывает один раз при появлении в окне.
    const photoFrames = '.about-photo, .program-photo, .practice-card figure, .gateway-fitness .gateway-media';
    const revealTargets = '.section-heading, .about-main h2, .about-quote, .eroflex-feature-copy, #faq-title, .footer-main, .gateway, .course, .online-card, .practice-card, .price-group, .partner-list article, .faq details';
    const revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const element = entry.target;
        revealObserver.unobserve(element);

        scope.execute(() => {
          if (element.matches(photoFrames)) {
            animate(element, {
              clipPath: ['inset(8% 12% 8% 12%)', 'inset(0% 0% 0% 0%)'],
              duration: 900, ease: 'outQuart'
            });
          } else {
            animate(element, {
              opacity: [0.52, 1], translateY: [18, 0],
              duration: 750, ease: 'outQuart'
            });
          }
        });
      });
    }, { rootMargin: '0px 0px -5% 0px', threshold: 0.08 });

    document.querySelectorAll(revealTargets + ', ' + photoFrames).forEach(element => revealObserver.observe(element));

    // На настольных устройствах портрет реагирует на движение курсора,
    // а изображения в карточках плавно приближаются при наведении.
    if (scope.matches.finePointer) {
      const depthLayer = createAnimatable('.hero-art-depth', {
        rotateX: { duration: 800, ease: 'outExpo' },
        rotateY: { duration: 800, ease: 'outExpo' }
      });
      heroFrame.addEventListener('pointermove', event => {
        const rect = heroFrame.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;
        depthLayer.rotateY(x * 12);
        depthLayer.rotateX(y * -12);
      }, listenerOptions);
      heroFrame.addEventListener('pointerleave', () => {
        depthLayer.rotateY(0);
        depthLayer.rotateX(0);
      }, listenerOptions);

      document.querySelectorAll('.gateway-fitness, .online-card, .practice-card, .about-photo').forEach(card => {
        const photo = card.querySelector('img');
        if (!photo) return;
        const zoom = createAnimatable(photo, { scale: { duration: 600, ease: 'outQuart' } });
        card.addEventListener('pointerenter', () => zoom.scale(1.065), listenerOptions);
        card.addEventListener('pointerleave', () => zoom.scale(1), listenerOptions);
      });
    }

    // Анимируем появление мобильного меню и раскрытие ответа.
    menuToggle.addEventListener('click', () => {
      if (!mainNav.classList.contains('is-open')) return;
      scope.execute(() => animate(mainNav, {
        opacity: [0.6, 1], clipPath: ['inset(0% 0% 100% 0%)', 'inset(0% 0% 0% 0%)'],
        duration: 340, ease: 'outQuart'
      }));
    }, listenerOptions);

    document.querySelectorAll('.faq details').forEach(details => {
      details.addEventListener('toggle', () => {
        if (!details.open) return;
        scope.execute(() => animate(details.querySelector('p'), {
          opacity: [0.55, 1], translateY: [-5, 0], duration: 340, ease: 'outQuart'
        }));
      }, listenerOptions);
    });

    return () => {
      revealObserver.disconnect();
      events.abort();
    };
  });
}
